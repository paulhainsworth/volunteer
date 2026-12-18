import os
import subprocess
import tempfile
import unittest
from pathlib import Path


runner = Path(__file__).resolve().parents[2] / "scripts" / "run-nica-monitor-local.sh"


class LocalNicaMonitorTests(unittest.TestCase):
    def test_notifies_about_new_failures_during_an_existing_alert(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            programs = root / "bin"
            programs.mkdir()
            state = root / "state"
            notifications = root / "notifications"
            python_stub = programs / "python3"
            python_stub.write_text('#!/bin/sh\nprintf "%s\\n" "$MONITOR_RESULT"\nexit "$MONITOR_EXIT"\n')
            python_stub.chmod(0o700)
            notify_stub = programs / "osascript"
            notify_stub.write_text('#!/bin/sh\nprintf "notice\\n" >> "$NOTIFICATION_LOG"\n')
            notify_stub.chmod(0o700)
            environment = {
                **os.environ,
                "PATH": f"{programs}:{os.environ['PATH']}",
                "NOTIFICATION_LOG": str(notifications),
            }

            def check(exit_code, message):
                process = subprocess.run(
                    ["sh", runner, state],
                    env={**environment, "MONITOR_EXIT": str(exit_code), "MONITOR_RESULT": message},
                    capture_output=True,
                    text=True,
                    timeout=5,
                )
                self.assertEqual(process.returncode, exit_code, process.stderr)
                record = (state / "last-check.txt").read_text().splitlines()
                self.assertEqual(record[0], "OK" if exit_code == 0 else "ALERT")
                self.assertEqual(record[2], message)

            check(0, "Fresh run")
            self.assertFalse(notifications.exists())
            check(1, "Schedule is stale")
            self.assertIn("Schedule is stale", (state / "last-alert.txt").read_text())
            check(1, "Schedule is still stale")
            self.assertEqual(notifications.read_text().splitlines(), ["notice"])
            check(3, "Schedule is stale and request failed")
            self.assertIn("request failed", (state / "last-alert.txt").read_text())
            self.assertEqual(notifications.read_text().splitlines(), ["notice", "notice"])
            check(2, "Request still failing after schedule recovered")
            self.assertEqual(notifications.read_text().splitlines(), ["notice", "notice"])
            check(6, "Request still failing and metadata is unavailable")
            check(6, "Request still failing and metadata is still unavailable")
            self.assertEqual(notifications.read_text().splitlines(), ["notice"] * 3)
            check(0, "Schedule recovered")
            check(2, "Request failed again")
            self.assertIn("Request failed", (state / "last-alert.txt").read_text())
            self.assertEqual(notifications.read_text().splitlines(), ["notice"] * 4)


if __name__ == "__main__":
    unittest.main()
