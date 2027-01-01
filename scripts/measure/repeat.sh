#!/usr/bin/env bash
set -uo pipefail
measure=$PWD/scripts/measure
commit=${1:?the commit to measure}
rounds=${2:?how often}
git worktree add -q --detach /tmp/tool "$commit"
cd /tmp/tool/tools/screen-feedback || exit 1
npm ci --prefix /tmp/tool --ignore-scripts --no-audit --no-fund

busy() {
  for _ in $(seq "$1"); do
    (while :; do :; done) &
  done
}
deliveries() {
  git checkout -q -- .
  node "$measure/trace.mjs" deliveries "$1"
  failed=0
  leaks=0
  for _ in $(seq "$rounds"); do
    node --test node/deliveries.test.ts >/tmp/said.txt || failed=$((failed + 1))
    grep -q "LEAK" /tmp/said.txt && leaks=$((leaks + 1))
    grep "LEAK\|^✖ .*ms" /tmp/said.txt | sort | uniq -c
  done
  echo "RESULT deliveries slow=$1 rounds=$rounds failed=$failed withLeak=$leaks"
}
details() {
  git checkout -q -- .
  node "$measure/trace.mjs" details "$1"
  failed=0
  for _ in $(seq "$rounds"); do
    : >/tmp/trace.txt
    if ! node --test --test-name-pattern="a later mark adds only" node/details.browser.test.ts >/tmp/said.txt; then
      failed=$((failed + 1))
      grep -m1 -A12 "AssertionError" /tmp/said.txt
      echo "TRACE of a failure"
      cat /tmp/trace.txt
    fi
  done
  echo "TRACE of the last round"
  cat /tmp/trace.txt
  echo "RESULT details slow=$1 rounds=$rounds failed=$failed"
}
deliveries 1
deliveries 40
details 0
details 1500
busy 8
deliveries 1
details 0
git checkout -q -- .
jobs -p | xargs kill
