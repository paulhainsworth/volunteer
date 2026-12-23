import contextlib
import importlib.util
import io
import subprocess
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch


path = Path(__file__).resolve().parents[2] / "scripts" / "check-nica-schedule.py"
spec = importlib.util.spec_from_file_location("nica_schedule", path)
schedule = importlib.util.module_from_spec(spec)
spec.loader.exec_module(schedule)


def scheduled_run(age, status="completed"):
    return {
        "databaseId": 123,
        "createdAt": (datetime.now(timezone.utc) - timedelta(minutes=age)).isoformat(),
        "status": status,
    }


def completed_digest_step(conclusion):
    return {"jobs": [{"steps": [
        {"name": schedule.DIGEST_STEP, "conclusion": conclusion},
        {"name": "Check scheduled run freshness", "conclusion": "failure"},
    ]}]}


class NicaScheduleMonitorTests(unittest.TestCase):
    def run_monitor(self, *responses):
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch.object(schedule, "github_json", side_effect=responses) as github:
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                status = schedule.monitor("fixture/project")
                self.calls = [call.args for call in github.call_args_list]
        return status, stdout.getvalue(), stderr.getvalue()

    def test_fresh_run_with_successful_digest_step(self):
        status, stdout, stderr = self.run_monitor([scheduled_run(5)], completed_digest_step("success"))
        self.assertEqual(status, 0)
        self.assertIn("request completed successfully", stdout)
        self.assertEqual(stderr, "")
        self.assertIn("schedule", self.calls[0])
        self.assertEqual(self.calls[1], ("run", "view", "123", "--repo", "fixture/project", "--json", "jobs"))

    def test_overnight_gap_within_the_daily_schedule(self):
        status, stdout, stderr = self.run_monitor([scheduled_run(23 * 60)], completed_digest_step("success"))
        self.assertEqual(status, 0)
        self.assertIn("request completed successfully", stdout)
        self.assertEqual(stderr, "")

    def test_stale_schedule_is_distinct_from_successful_request(self):
        status, stdout, stderr = self.run_monitor([scheduled_run(31 * 60)], completed_digest_step("success"))
        self.assertEqual(status, 1)
        self.assertIn("request completed successfully", stdout)
        self.assertIn("run age exceeded 30 hours", stderr)

    def test_failed_or_skipped_request_is_reported_on_a_fresh_schedule(self):
        for conclusion in ("failure", "skipped", "cancelled"):
            with self.subTest(conclusion=conclusion):
                status, stdout, stderr = self.run_monitor([scheduled_run(5)], completed_digest_step(conclusion))
                self.assertEqual(status, schedule.REQUEST_FAILED)
                self.assertIn("run age was", stdout)
                self.assertIn("request did not complete successfully", stderr)

    def test_missing_runs_and_pending_runs_do_not_query_jobs(self):
        status, _, stderr = self.run_monitor([])
        self.assertEqual(status, 1)
        self.assertIn("No scheduled NICA run found", stderr)
        self.assertEqual(len(self.calls), 1)
        status, stdout, stderr = self.run_monitor([scheduled_run(5, "in_progress")])
        self.assertEqual(status, 0)
        self.assertIn("still pending", stdout)
        self.assertEqual(len(self.calls), 1)

    def test_invalid_metadata_and_missing_digest_step_fail_closed(self):
        status, _, stderr = self.run_monitor([scheduled_run(5, "unknown")])
        self.assertEqual(status, schedule.METADATA_UNAVAILABLE)
        self.assertIn("Could not verify NICA workflow metadata", stderr)
        status, _, stderr = self.run_monitor([scheduled_run(5)], {"jobs": []})
        self.assertEqual(status, schedule.REQUEST_FAILED)
        self.assertIn("request did not complete successfully", stderr)

    def test_metadata_timeout_and_errors_keep_provider_output_private(self):
        for error in (
            subprocess.TimeoutExpired("gh", 20, stderr="fixture private output"),
            subprocess.CalledProcessError(1, "gh", stderr="fixture private output"),
            ValueError("fixture private output"),
        ):
            with self.subTest(error=type(error)):
                status, _, stderr = self.run_monitor([scheduled_run(2)], error)
                self.assertEqual(status, schedule.METADATA_UNAVAILABLE)
                self.assertIn("Could not verify NICA workflow metadata", stderr)
                self.assertNotIn("fixture private output", stderr)

    def test_schedule_delay_is_retained_when_request_fails_or_cannot_be_verified(self):
        status, _, stderr = self.run_monitor([scheduled_run(31 * 60)], completed_digest_step("failure"))
        self.assertEqual(status, 1 | schedule.REQUEST_FAILED)
        self.assertIn("run age exceeded", stderr)
        self.assertIn("request did not complete successfully", stderr)

        status, _, stderr = self.run_monitor([scheduled_run(31 * 60)], ValueError())
        self.assertEqual(status, 1 | schedule.METADATA_UNAVAILABLE)
        self.assertIn("run age exceeded", stderr)
        self.assertIn("Could not verify NICA workflow metadata", stderr)

    def test_existing_workflow_mode_measures_the_gap_to_its_previous_run(self):
        previous = {**scheduled_run(31 * 60), "databaseId": 122}
        with patch.object(sys, "argv", ["check-nica-schedule.py", "123"]):
            with patch.object(schedule.json, "load", return_value=[scheduled_run(5), previous]):
                with contextlib.redirect_stderr(io.StringIO()) as stderr:
                    self.assertEqual(schedule.main(), 1)
        self.assertIn("NICA schedule gap exceeded 30 hours", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
