#!/usr/bin/env bash
set -uo pipefail
before=${1:?the commit without the repair}
after=${2:?the commit with the tests}
tool=$(mktemp -d)/tool
git worktree add -q --detach "$tool" "$before"
npm ci --prefix "$tool" --ignore-scripts --no-audit --no-fund >/dev/null
cd "$tool/tools/screen-feedback" || exit 1
for commit in "$before" "$after"; do
  git checkout -q "$commit" -- browser/sessions core
  git checkout -q "$after" -- browser/sessions/by-asking.test.ts
  echo "RESULT code of $commit"
  node --test browser/sessions/by-asking.test.ts | grep -E "✖|✔" | sort -u
done
