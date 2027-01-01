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

begin
tools=.shared-files/tools
npm ci --prefix "$tools" --workspace tools/screen-feedback --omit=dev --ignore-scripts --no-audit --no-fund
npm install --save-dev --no-audit --no-fund vite
cp "$source"/scripts/measure/app/* .
npx vite build --outDir "$app/without" --logLevel warn
cat >vite.config.js <<'E'
import { screenFeedbackForVite } from "./.shared-files/tools/tools/screen-feedback/node/vite-plugin.ts";

export default { plugins: [screenFeedbackForVite()] };
E
npx vite build --outDir "$app/with" --logLevel warn
if diff -r without with; then echo "RESULT the release is the same with and without the tool"; fi
echo "RESULT mentions in the release: $(grep -rli feedback with | wc -l)"
git add -A
echo "RESULT files that git would take: $(git diff --cached --name-only | grep -v '^with' | tr '\n' ' ')"
xvfb-run -a node "$source/scripts/measure/trial.mjs" "$app"
git status --short | grep -v '^A'
