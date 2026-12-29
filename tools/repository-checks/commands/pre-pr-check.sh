#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$repo_root"

sh_list="$(git ls-files '*.sh' '*.bash')"
if [[ -z "$sh_list" ]]; then
  echo "pre-pr-check: git ls-files returned no shell scripts" >&2
  exit 1
fi
mapfile -t sh_files <<<"$sh_list"
for f in "${sh_files[@]}"; do
  if [[ -f "$f" ]]; then
    bash -n "$f"
  fi
done

node -e '
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const files = execFileSync("git", ["ls-files", "*.json"], { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter(Boolean);
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  try {
    JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    console.error("pre-pr-check: invalid JSON in " + file + ": " + error.message);
    process.exitCode = 1;
  }
}
'

node --test --test-reporter=dot \
  tools/repository-checks/create-game/templates/browser/simulation/play.test.ts

if [[ -d node_modules ]] && command -v npm >/dev/null 2>&1; then
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run tests
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run check -- --files-only
  NO_UPDATE_NOTIFIER=1 NPM_CONFIG_UPDATE_NOTIFIER=false npm run check:servers
else
  echo "SKIP: node_modules or npm unavailable; full repository-checks suite skipped (CI runs it)" >&2
fi
