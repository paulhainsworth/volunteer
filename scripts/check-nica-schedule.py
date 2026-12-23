"""Check scheduled workflow history without exposing job output."""

import argparse
import json
import subprocess
import sys
from datetime import datetime, timedelta, timezone


WORKFLOW = "nica-coach-digest-cron.yml"
DIGEST_STEP = "POST send-nica-coach-digest"
REQUEST_FAILED = 2
METADATA_UNAVAILABLE = 4
# The workflow runs twice a day, about 23 hours apart overnight. Thirty hours
# allows a late GitHub start and still fails when a calendar day is missed.
MAX_SCHEDULE_GAP = timedelta(hours=30)


def check_gap(current, previous, latest):
    if previous is None:
        if latest:
            print("No scheduled NICA run found.", file=sys.stderr)
            return 1
        print("No earlier scheduled NICA run is available for comparison.")
        return 0
    if previous > current:
        raise ValueError("Run timestamp is in the future")

    gap = current - previous
    metric = "Latest scheduled NICA run age" if latest else "NICA schedule gap"
    minutes = int(gap.total_seconds() // 60)
    if gap > MAX_SCHEDULE_GAP:
        limit_hours = int(MAX_SCHEDULE_GAP.total_seconds() // 3600)
        print(f"{metric} exceeded {limit_hours} hours ({minutes} minutes).", file=sys.stderr)
        return 1
    print(f"{metric} was {minutes} minutes.")
    return 0


def created_at(run):
    return datetime.fromisoformat(run["createdAt"].replace("Z", "+00:00"))


def github_json(*arguments):
    result = subprocess.run(
        ["gh", *arguments], capture_output=True, text=True, check=True, timeout=20
    )
    return json.loads(result.stdout)


def monitor(repo):
    now = datetime.now(timezone.utc)
    freshness = 0
    try:
        runs = github_json(
            "run", "list", "--repo", repo, "--workflow", WORKFLOW, "--branch", "main",
            "--event", "schedule", "--limit", "1", "--json", "databaseId,createdAt,status",
        )
        run = runs[0] if runs else None
        freshness = check_gap(now, created_at(run) if run is not None else None, latest=True)
        if run is None:
            return freshness
        if run["status"] in {"queued", "in_progress", "requested", "waiting", "pending"}:
            print("The latest scheduled NICA workflow is still pending.")
            return freshness
        if run["status"] != "completed":
            raise ValueError("Unrecognized scheduled run status")
        details = github_json("run", "view", str(run["databaseId"]), "--repo", repo, "--json", "jobs")
        digest_steps = [
            step for job in details["jobs"] for step in job["steps"] if step["name"] == DIGEST_STEP
        ]
    except (OSError, subprocess.SubprocessError, IndexError, KeyError, ValueError, TypeError, AttributeError):
        print("Could not verify NICA workflow metadata.", file=sys.stderr)
        return freshness | METADATA_UNAVAILABLE

    if len(digest_steps) == 1 and digest_steps[0].get("conclusion") == "success":
        print("The latest scheduled NICA digest request completed successfully.")
        return freshness

    print("The latest scheduled NICA digest request did not complete successfully.", file=sys.stderr)
    return freshness | REQUEST_FAILED


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("run_id", nargs="?")
    mode.add_argument("--latest", action="store_true", help="Check age of the newest scheduled run")
    mode.add_argument("--monitor", metavar="OWNER/REPO", help="Check GitHub schedule and digest request status")
    args = parser.parse_args()

    if args.monitor:
        return monitor(args.monitor)

    try:
        runs = {str(run["databaseId"]): created_at(run) for run in json.load(sys.stdin)}
        if args.latest:
            return check_gap(datetime.now(timezone.utc), max(runs.values(), default=None), latest=True)
        current = runs[args.run_id]
        previous = max((created for created in runs.values() if created < current), default=None)
        return check_gap(current, previous, latest=False)
    except (IndexError, KeyError, ValueError, TypeError, AttributeError):
        print("Could not verify the NICA schedule history.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
