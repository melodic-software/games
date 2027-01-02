#!/usr/bin/env bash
set -uo pipefail
version=$1 kind=$2 rounds=5 pattern=.
if [[ $version == unrepaired ]]; then
  git checkout 47f7a3a5 -- node/persistent-profile/{reach-browser,own-pages,clear}.ts node/browsers/windows-host/reach-browser.ps1
  rounds=3 pattern="came together|person closed|inside another"
fi
for round in $(seq "$rounds"); do
  timeout 600 node --test --test-timeout=180000 --test-name-pattern="$pattern" "node/persistent-profile/persistent-profile.$kind.ts" >"/tmp/round-$round.txt" 2>&1
  echo "ROUND $round ended with $?"
  grep -E "^ *[✖✔]|^  (AssertionError|Error|Failure)|AssertionError" "/tmp/round-$round.txt" | sed "s/^/ROUND $round /"
done
if [[ $kind == test ]]; then
  node --test node/persistent-profile/reach-browser.test.ts node/headed-browser.test.ts
fi
exit 0
