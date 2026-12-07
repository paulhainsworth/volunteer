#!/bin/sh
# Keep the last check and alert, and notify the signed-in Mac user about new problems.
set -eu
umask 077

state_dir=${1:?Usage: run-nica-monitor-local.sh STATE_DIRECTORY}
script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
mkdir -p "$state_dir"
last_check="$state_dir/last-check.txt"

previous_alerts=0
previous_code=$(tail -n 1 "$last_check" 2>/dev/null || true)
case "$previous_code" in
  "Alert code: "[0-7]) previous_alerts=${previous_code##* } ;;
esac

monitor_exit=0
result=$("${NICA_MONITOR_PYTHON:-python3}" "$script_dir/check-nica-schedule.py" --monitor paulhainsworth/volunteer 2>&1) || monitor_exit=$?
state=OK
alerts=$monitor_exit
if [ "$alerts" -gt 7 ]; then
  alerts=4
fi
if [ "$monitor_exit" -ne 0 ]; then
  state=ALERT
fi

record=$(mktemp "$state_dir/check.XXXXXX")
trap 'rm -f "$record"' EXIT
printf '%s\n%s\n%s\nAlert code: %s\n' "$state" "$(date -u '+%Y-%m-%d %H:%M:%S UTC')" "$result" "$alerts" > "$record"
mv "$record" "$last_check"

if [ "$((alerts & ~previous_alerts))" -ne 0 ]; then
  cp "$last_check" "$state_dir/last-alert.txt"
  osascript -e '
    on run argv
      display notification (item 1 of argv) with title "Volunteer Hub NICA monitor"
    end run' "$result" >/dev/null 2>&1 || true
fi

exit "$monitor_exit"
