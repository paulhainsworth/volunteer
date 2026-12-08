import contextlib
import importlib.util
import io
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch


path = Path(__file__).resolve().parents[2] / "scripts" / "check-clinic-confirmations.py"
spec = importlib.util.spec_from_file_location("clinic_confirmations", path)
clinic = importlib.util.module_from_spec(spec)
spec.loader.exec_module(clinic)


class ClinicConfirmationMonitorTests(unittest.TestCase):
    def test_reports_only_counts_and_alerts_for_unrecorded_confirmations(self):
        header = "registrations,recorded_confirmations,unrecorded_confirmations\n"
        for counts, expected_exit in (("0,0,0", 0), ("2,2,0", 0), ("2,1,1", 1)):
            with self.subTest(counts=counts):
                result = subprocess.CompletedProcess([], 0, stdout=header + counts + "\n")
                output = io.StringIO()
                with patch.object(clinic.subprocess, "run", return_value=result) as run:
                    with contextlib.redirect_stdout(output):
                        self.assertEqual(clinic.main(), expected_exit)
                self.assertIn(str(clinic.REPORT), run.call_args.args[0])
                self.assertIn("-w", run.call_args.args[0])
                total, recorded, missing = counts.split(",")
                self.assertEqual(output.getvalue(),
                                 f"Clinic registrations: {total}. Confirmations recorded: {recorded}. Unrecorded: {missing}.\n")

    def test_redacts_failures_and_rejects_inconsistent_counts(self):
        for outcome in (
            subprocess.CalledProcessError(1, "psql", stderr="fixture private diagnostics"),
            subprocess.TimeoutExpired("psql", 20, stderr="fixture private diagnostics"),
            subprocess.CompletedProcess([], 0, stdout="registrations,recorded_confirmations,unrecorded_confirmations\n1,2,0\n"),
        ):
            with self.subTest(error=type(outcome)):
                options = {"side_effect": outcome} if isinstance(outcome, Exception) else {"return_value": outcome}
                output = io.StringIO()
                with patch.object(clinic.subprocess, "run", **options):
                    with contextlib.redirect_stderr(output):
                        self.assertEqual(clinic.main(), 2)
                self.assertEqual(output.getvalue(), "Could not verify clinic confirmation counts.\n")
