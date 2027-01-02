#!/usr/bin/env bash
set -uo pipefail
if [[ $1 == unrepaired ]]; then
  git checkout 91fcd38e -- node/persistent-profile/{reach-browser,open-window,local-chromium}.ts
fi
together=${2:-3}
round() {
  timeout 300 node --test-timeout=60000 "node/persistent-profile/persistent-profile.$3.ts" >"/tmp/round-$1.txt" 2>&1
  echo "ROUND $1 ended with $?"
  grep -E "WITNESS|^  ✖" "/tmp/round-$1.txt" | sed "s/^/ROUND $1 /"
}
node --test --test-timeout=60000 node/persistent-profile/reach-browser.test.ts 2>&1 | grep -E "^(✔|✖)" | sed "s/^/ROUND 0 /"
for one in $(seq 6); do
  for two in $(seq "$together"); do
    round "$one-$two" "$one" "${3:-test}" &
  done
  wait
done
