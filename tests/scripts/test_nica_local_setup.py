import contextlib
import importlib.util
import io
import plistlib
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch


path = Path(__file__).resolve().parents[2] / "scripts" / "setup-nica-monitor-local.py"
spec = importlib.util.spec_from_file_location("nica_local_setup", path)
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class LocalNicaSetupTests(unittest.TestCase):
    def test_update_restarts_agent_and_retains_check_and_alert(self):
        with tempfile.TemporaryDirectory() as directory:
            library = Path(directory) / "Library"
            state = library / "Application Support" / "Volunteer Hub" / "NICA Monitor"
            state.mkdir(parents=True)
            (state / "last-check.txt").write_text("ALERT\n")
            (state / "last-alert.txt").write_text("Last alert\n")
            agent = library / "LaunchAgents" / f"{setup.LABEL}.plist"
            domain = "gui/501"
            service = f"{domain}/{setup.LABEL}"

            with patch.object(setup.shutil, "which", return_value="/opt/homebrew/bin/gh"):
                with patch.object(setup, "launchctl", return_value=subprocess.CompletedProcess([], 0)) as ctl:
                    with contextlib.redirect_stdout(io.StringIO()):
                        setup.install(agent, state, domain)

            self.assertEqual([call.args for call in ctl.call_args_list], [
                ("print", service), ("bootout", service),
                ("enable", service), ("bootstrap", domain, str(agent)),
            ])
            plist = plistlib.loads(agent.read_bytes())
            self.assertEqual(plist["StartInterval"], 900)
            self.assertTrue(plist["RunAtLoad"])
            self.assertEqual(plist["ProgramArguments"][-1], str(state))
            self.assertEqual((state / "last-check.txt").read_text(), "ALERT\n")
            self.assertEqual((state / "last-alert.txt").read_text(), "Last alert\n")

    def test_stop_disables_agent_and_leaves_records_readable(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory) / "Library" / "Application Support" / "Volunteer Hub" / "NICA Monitor"
            state.mkdir(parents=True)
            (state / "last-check.txt").write_text("ALERT\n")
            service = f"gui/501/{setup.LABEL}"

            with patch.object(sys, "platform", "darwin"), patch.object(sys, "argv", [str(path), "stop"]):
                with patch.object(setup.Path, "home", return_value=Path(directory)), patch.object(setup.os, "getuid", return_value=501):
                    with patch.object(setup.os, "umask"):
                        with patch.object(setup, "launchctl", return_value=subprocess.CompletedProcess([], 0)) as ctl:
                            with contextlib.redirect_stdout(io.StringIO()):
                                self.assertEqual(setup.main(), 0)

            self.assertEqual([call.args for call in ctl.call_args_list], [
                ("disable", service), ("print", service), ("bootout", service),
            ])
            self.assertEqual((state / "last-check.txt").read_text(), "ALERT\n")

    def test_status_reports_whether_the_loaded_agent_has_a_recent_result(self):
        now = datetime(2026, 12, 6, 15, 30, tzinfo=timezone.utc)
        cases = (
            ("healthy", 0, "OK\n2026-12-06 15:15:00 UTC\n", 0, "\nOK\n"),
            ("alert at cutoff", 0, "ALERT\n2026-12-06 15:00:00 UTC\n", 0, "\nALERT\n"),
            ("stale", 0, "OK\n2026-12-06 14:59:59 UTC\n", 1, "older than 30 minutes"),
            ("stopped", 1, "OK\n2026-12-06 15:15:00 UTC\n", 1, "Monitor not loaded."),
            ("missing", 0, None, 1, "No local check result"),
            ("incomplete", 0, "OK\n", 1, "result is invalid"),
            ("unexpected label", 0, "UNKNOWN\n2026-12-06 15:15:00 UTC\n", 1, "result is invalid"),
            ("future", 0, "OK\n2026-12-06 15:30:01 UTC\n", 1, "result is invalid"),
        )
        for name, launchctl_exit, record, expected_exit, message in cases:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                state = Path(directory)
                if record is not None:
                    (state / "last-check.txt").write_text(record)
                output = io.StringIO()
                completed = subprocess.CompletedProcess([], launchctl_exit)
                with patch.object(setup, "launchctl", return_value=completed):
                    with contextlib.redirect_stdout(output):
                        self.assertEqual(setup.status("gui/501/example", state, now), expected_exit)
                self.assertIn(message, output.getvalue())


if __name__ == "__main__":
    unittest.main()
