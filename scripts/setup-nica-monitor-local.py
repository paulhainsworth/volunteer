"""Install, inspect, or stop the Volunteer Hub NICA LaunchAgent on this Mac."""

import argparse
import os
import plistlib
import shutil
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory


LABEL = "com.berkeleyomnium.volunteer-nica-monitor"
INTERVAL = 15 * 60
SCRIPTS = Path(__file__).resolve().parent


def launchctl(*arguments, check=False):
    return subprocess.run(
        ["/bin/launchctl", *arguments], capture_output=True, text=True, check=check, timeout=15
    )


def stop(service):
    if launchctl("print", service).returncode == 0:
        launchctl("bootout", service, check=True)


def install(agent, state, domain):
    github = shutil.which("gh")
    if github is None:
        raise RuntimeError("Install the GitHub CLI and sign in before setting up the monitor.")

    state.mkdir(parents=True, exist_ok=True)
    agent.parent.mkdir(parents=True, exist_ok=True)
    filenames = ("run-nica-monitor-local.sh", "check-nica-schedule.py")
    service = f"{domain}/{LABEL}"
    settings = {
        "Label": LABEL,
        "ProgramArguments": ["/bin/sh", str(state / filenames[0]), str(state)],
        "EnvironmentVariables": {
            "PATH": f"{Path(github).parent}:/usr/bin:/bin",
            "NICA_MONITOR_PYTHON": sys.executable,
        },
        "RunAtLoad": True,
        "StartInterval": INTERVAL,
    }

    with TemporaryDirectory(dir=agent.parent.parent) as temporary:
        staged = Path(temporary)
        for filename in filenames:
            shutil.copyfile(SCRIPTS / filename, staged / filename)
        (staged / agent.name).write_bytes(plistlib.dumps(settings))

        stop(service)
        for filename in filenames:
            (staged / filename).replace(state / filename)
        (staged / agent.name).replace(agent)

    launchctl("enable", service, check=True)
    launchctl("bootstrap", domain, str(agent), check=True)
    print(f"Monitor installed with a {INTERVAL // 60}-minute interval. Results are in {state}.")


def status(service, state, now):
    loaded = launchctl("print", service).returncode == 0
    print(f"Monitor {'loaded' if loaded else 'not loaded'}.")
    try:
        result = (state / "last-check.txt").read_text()
    except FileNotFoundError:
        print("No local check result has been recorded.")
        return 1

    lines = result.splitlines()
    try:
        label, timestamp, *_ = lines
        checked_at = datetime.strptime(timestamp, "%Y-%m-%d %H:%M:%S UTC").replace(tzinfo=timezone.utc)
        if label not in ("OK", "ALERT") or checked_at > now:
            raise ValueError
    except ValueError:
        print("The local check result is invalid.")
        return 1

    print(result.rstrip())
    if now - checked_at > timedelta(seconds=2 * INTERVAL):
        print(f"The last local check is older than {2 * INTERVAL // 60} minutes.")
        return 1
    return 0 if loaded else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("install", "status", "stop"))
    action = parser.parse_args().action
    if sys.platform != "darwin":
        parser.error("The local LaunchAgent is available on macOS.")

    library = Path.home() / "Library"
    agent = library / "LaunchAgents" / f"{LABEL}.plist"
    state = library / "Application Support" / "Volunteer Hub" / "NICA Monitor"
    domain = f"gui/{os.getuid()}"
    service = f"{domain}/{LABEL}"
    os.umask(0o077)

    try:
        if action == "install":
            install(agent, state, domain)
        elif action == "stop":
            launchctl("disable", service, check=True)
            stop(service)
            print(f"Monitor disabled. Local records remain in {state}.")
        else:
            return status(service, state, datetime.now(timezone.utc))
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"Could not {action} the local monitor: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
