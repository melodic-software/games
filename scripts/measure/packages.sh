#!/usr/bin/env bash
set -uo pipefail
repository=https://github.com/melodic-software/tools
commit=${1:-$(cat scripts/measure/commit.txt)}
source=$PWD
standards=$(mktemp -d)
git -C "$standards" init -q
git -C "$standards" fetch -q --depth=1 https://github.com/melodic-software/standards HEAD
git -C "$standards" show FETCH_HEAD:components/shared-files/shared-files.mjs >"$standards/shared-files.mjs"
toolCommit=$(git -C "$standards" rev-parse FETCH_HEAD)

begin() {
  app=$(mktemp -d)
  cd "$app" || exit 1
  git init -q
  cp "$standards/shared-files.mjs" .
  echo '/.shared-files/' >.gitignore
  echo 'node_modules' >>.gitignore
  cat >shared-files.json <<E
{
  "tool": {"repository": "https://github.com/melodic-software/standards", "commit": "$toolCommit", "path": "components/shared-files/fetch-shared-files.mjs"},
  "homes": [{"repository": "$repository", "commit": "$commit", "to": ".shared-files/tools", "paths": ["package.json", "package-lock.json", "libraries", "tools/screen-feedback"]}]
}
E
  echo '{"name":"app","private":true,"type":"module"}' >package.json
  time node shared-files.mjs
}
size() {
  echo "RESULT $1 exit=$2 packages=$(find "$3" -name package.json -path '*node_modules*' -not -path '*/node_modules/*/node_modules/.*' | grep -cE 'node_modules/(@[^/]+/)?[^/]+/package.json$') size=$(du -sm "$3" | cut -f1)MB fetched=$(du -sm .shared-files --exclude=node_modules | cut -f1)MB"
  node .shared-files/tools/tools/screen-feedback/commands/screen-feedback.ts --help >/tmp/help.txt
  echo "RESULT $1 help exit=$? lines=$(wc -l </tmp/help.txt)"
}

begin
time npm ci --prefix .shared-files/tools --workspace tools/screen-feedback --omit=dev --ignore-scripts --no-audit --no-fund
size one-workspace $? .shared-files/tools/node_modules
find .shared-files/tools/node_modules -maxdepth 1 -printf '%f '

begin
time npm ci --prefix .shared-files/tools --ignore-scripts --no-audit --no-fund
size whole-lock $? .shared-files/tools/node_modules

begin
echo '{"name":"app","private":true,"type":"module","workspaces":[".shared-files/tools/libraries/*",".shared-files/tools/tools/*"]}' >package.json
time npm install --ignore-scripts --no-audit --no-fund
size as-workspaces $? node_modules
du -sm node_modules/* node_modules/@*/* | sort -rn | head -12

cd "$source" || exit 1
