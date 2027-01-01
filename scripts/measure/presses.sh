#!/usr/bin/env bash
set -uo pipefail
source=$PWD
measure=$source/scripts/measure
for commit in "$@"; do
  tool=$(mktemp -d)/tool
  git worktree add -q --detach "$tool" "$commit"
  npm ci --prefix "$tool" --ignore-scripts --no-audit --no-fund >/dev/null
  cd "$tool/tools/screen-feedback" || exit 1
  node "$measure/trace.mjs" presses
  git diff --stat
  cp "$source/tools/screen-feedback/node/presses.browser.test.ts" node/
  echo "RESULT commit $commit"
  NEEDS_ALL_BROWSERS=1 node --test node/presses.browser.test.ts | grep -E "RESULT|✖|✔|Error"
done
