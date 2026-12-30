#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$repo_root"

node --test --test-reporter=dot \
  tools/repository-checks/create-game/templates/browser/simulation/play.test.ts

if [[ -d node_modules ]] && command -v npm >/dev/null 2>&1; then
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run tests
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run check -- --files-only
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run check:servers
else
  echo "SKIP: node_modules or npm unavailable; full repository-checks suite skipped (CI runs it)" >&2
fi
