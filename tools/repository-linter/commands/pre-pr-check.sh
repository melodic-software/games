#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$repo_root"

if [[ -d node_modules ]] && command -v npm >/dev/null 2>&1; then
  npm run --silent --script-shell=bash shared-files
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run tests
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run check -- --files-only
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run check:servers
else
  echo "SKIP: node_modules or npm unavailable; full repository-linter suite skipped (CI runs it)" >&2
fi
