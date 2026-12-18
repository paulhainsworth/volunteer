"""Check recent clinic confirmation counts using the configured psql connection."""

import csv
import subprocess
import sys
from pathlib import Path


REPORT = Path(__file__).resolve().parent / "sql" / "CHECK_CLINIC_CONFIRMATION_DELIVERY.sql"


def main():
    try:
        result = subprocess.run(
            ["psql", "-X", "-w", "--quiet", "--csv", "-v", "ON_ERROR_STOP=1", "-f", str(REPORT)],
            capture_output=True,
            text=True,
            check=True,
            timeout=20,
        )
        row, = csv.DictReader(result.stdout.splitlines())
        total = int(row["registrations"])
        recorded = int(row["recorded_confirmations"])
        unrecorded = int(row["unrecorded_confirmations"])
        if min(recorded, unrecorded) < 0 or total != recorded + unrecorded:
            raise ValueError
    except (OSError, subprocess.SubprocessError, csv.Error, KeyError, TypeError, ValueError):
        print("Could not verify clinic confirmation counts.", file=sys.stderr)
        return 2

    print(f"Clinic registrations: {total}. Confirmations recorded: {recorded}. Unrecorded: {unrecorded}.")
    return int(unrecorded > 0)


if __name__ == "__main__":
    sys.exit(main())
