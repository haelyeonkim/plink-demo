#!/usr/bin/env bash
# Runs flows in a real (headed) Chrome on a virtual display: bash e2e/run.sh F01 F02 ...
# With no arguments, runs every flow in order. Output also goes to e2e/.state/run-<flow>.log.
set -u
cd "$(dirname "$0")"
mkdir -p .state
flows=("$@")
[ ${#flows[@]} -eq 0 ] && flows=($(ls flows | sed -E 's/^(F[0-9]+[a-z]?)-.*/\1/' | sort -u))
status=0
for f in "${flows[@]}"; do
  file=$(ls flows/"$f"-*.mjs 2>/dev/null | head -1)
  [ -z "$file" ] && { echo "no flow $f" >&2; status=1; continue; }
  xvfb-run -a -s "-screen 0 1600x1000x24" node "$file" 2>&1 | tee ".state/run-$f.log" || status=1
done
exit $status
