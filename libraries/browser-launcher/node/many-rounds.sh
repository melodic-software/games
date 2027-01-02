#!/usr/bin/env bash
set -uo pipefail
version=$1 together=$2 kind=$3
if [[ $version == unrepaired ]]; then
  git checkout 91fcd38e -- node/persistent-profile/{reach-browser,open-window,local-chromium}.ts node/browsers/windows-host/reach-browser.ps1
fi
round() {
  timeout 300 node --test-timeout=60000 --test-name-pattern="in every window|same moment" "node/persistent-profile/persistent-profile.$kind.ts" >"/tmp/round-$1.txt" 2>&1
  echo "ROUND $1 ended with $?"
  grep -E "WITNESS|^  [✖✔]" "/tmp/round-$1.txt" | sed "s/^/ROUND $1 /"
}
for one in 1 2 3 4 5 6 7 8; do
  for two in $(seq "$together"); do
    round "$one-$two" &
  done
  wait
done
