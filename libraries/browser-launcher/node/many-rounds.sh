#!/usr/bin/env bash
set -uo pipefail
[[ $1 == new ]] || git checkout "$1" -- .
round() {
  timeout 110 node --test-reporter=tap --test-timeout=60000 node/persistent-profile/persistent-profile.test.ts >"/tmp/round-$1.txt" 2>&1
  echo "ROUND $1 ended with $?"
  grep -A 34 -E "^    not ok" "/tmp/round-$1.txt" | grep -vE "duration_ms|type:|location:|failureType|^ +(at .*node:|---|\.\.\.)" | sed "s/^/ROUND $1 /" | head -60
}
for one in 1 2 3 4 5 6; do
  round "$one-a" &
  round "$one-b" &
  round "$one-c" &
  wait
done
