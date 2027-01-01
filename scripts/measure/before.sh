#!/usr/bin/env bash
set -uo pipefail
git fetch -q origin d965598f2 2>/dev/null || git fetch -q origin feat/screen-feedback-first-use
git checkout -q FETCH_HEAD
git checkout -q FETCH_HEAD~1 -- tools/screen-feedback/schemas/feedback-log.schema.json
cd tools/screen-feedback || exit 1
node --test --test-name-pattern="links only to pages" node/log-file.test.ts
echo "RESULT with the schema before: exit $?"
git checkout -q FETCH_HEAD -- schemas/feedback-log.schema.json
node --test --test-name-pattern="links only to pages" node/log-file.test.ts
echo "RESULT with the schema after: exit $?"
