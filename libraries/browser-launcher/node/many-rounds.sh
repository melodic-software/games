#!/usr/bin/env bash
set -uo pipefail
if [[ $1 == waits ]]; then
  export WAIT_FOR_PREFERENCE=1
fi
round() {
  timeout 110 node --test-timeout=60000 node/persistent-profile/persistent-profile.test.ts >"/tmp/round-$1.txt" 2>&1
  echo "ROUND $1 ended with $?"
  grep -E "WITNESS|^  ✖" "/tmp/round-$1.txt" | sed "s/^/ROUND $1 /"
}
for one in 1 2 3 4 5 6; do
  round "$one-a" &
  round "$one-b" &
  round "$one-c" &
  wait
done
