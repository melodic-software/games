#!/usr/bin/env bash
set -uo pipefail
[[ $1 == new ]] || git checkout "$1" -- .
NODE_OPTIONS="--import $PWD/node/what-is-open.ts"
export NODE_OPTIONS
round() {
  timeout 150 node --test-timeout=60000 node/persistent-profile/persistent-profile.test.ts >"/tmp/round-$1.txt" 2>&1
  echo "ROUND $1 ended with $?"
  grep -E "✖|ℹ fail [1-9]|AssertionError|Error" "/tmp/round-$1.txt" | sed "s/^/ROUND $1 /" | head -8
}
for one in 1 2 3 4 5 6; do
  round "$one-a" &
  round "$one-b" &
  round "$one-c" &
  wait
done
cat /tmp/open.txt || true
