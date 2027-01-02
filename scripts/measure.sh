#!/usr/bin/env bash
set -u
: "${RUNNER_TEMP:?}"
base=28b24b32
tests=(
  tools/screen-feedback/node/{conversation-size,unread-reply,forced-colors,docking,own-windows,conversation,tooltips,small-form,marks}.browser.test.ts
  tools/screen-feedback/node/{find-store,storages}.test.ts
  tools/screen-feedback/commands/screen-feedback.test.ts
  tools/screen-feedback/browser/picture-key*.test.ts
  tools/design-options/browser/media/media-player.browser.test.ts
  libraries/tuning-panel/browser/tuning-panel.browser.test.ts
  libraries/design-system/browser/controls/menu.browser.test.ts
)
run() { node --test --test-concurrency=2 "$@" 2>&1; }
short() { grep -E "✖|^ℹ (tests|pass|fail)|Error|^ +'|^ +[+-] " | head -"${1:-60}"; }
broken() {
  local name="$1" file="$2" change="$3" test="$4" pattern="$5"
  echo "=== $name"
  sed -i "$change" "$file"
  git diff --stat -- "$file" | tail -1
  run --test-name-pattern="$pattern" "$test" | short 12
  git checkout -q -- "$file"
}
sf=tools/screen-feedback
case "$1" in
  tests) for one in "${tests[@]}"; do
    [[ -e $one ]] || continue
    echo "=== $one"
    run "$one" | tee -a "$RUNNER_TEMP/full.txt" | short
  done ;;
  old)
    git diff --name-only $base HEAD -- libraries tools | grep -vE "test|package.json" | xargs git checkout -q $base --
    for one in "${tests[@]}"; do
      [[ -e $one ]] || continue
      echo "=== $one"
      run "$one" | tee -a "$RUNNER_TEMP/full.txt" | short
    done
    ;;
  broken)
    broken "the messages are not anchored" $sf/browser/desk/desk.css 's/^\.editor-body > \.talk {/&overflow-anchor: none;/' $sf/node/own-windows.browser.test.ts "older messages stay"
    broken "a withdrawn mark looks like an open one" $sf/browser/desk/desk.css '/^\.pin\.number\[data-status="withdrawn"\] {/,/^}/d' $sf/node/marks.browser.test.ts "withdrawn comment is quiet"
    broken "a withdrawn number is as loud as an open mark in both places" $sf/browser/desk/desk.css 's/background: var(--count);/background: var(--ink);/' $sf/node/marks.browser.test.ts "withdrawn comment is quiet"
    broken "the edge is not drawn" $sf/browser/panes/panes.css '/^\.pane-edge::before {/,/^}/{/content/d}' $sf/node/forced-colors.browser.test.ts "the chosen row"
    broken "the edge has the color of the panel" $sf/browser/panes/panes.css 's/background: CanvasText/background: Canvas/' $sf/node/forced-colors.browser.test.ts "the chosen row"
    broken "the player compares the title" tools/design-options/browser/media/media-player.ts 's/playKey.ariaLabel !== face/playKey.title !== face/' tools/design-options/browser/media/media-player.browser.test.ts "."
    broken "the row compares the title" libraries/tuning-panel/browser/value-editors/value-row.ts 's/back.ariaLabel !== words/back.title !== words/' libraries/tuning-panel/browser/tuning-panel.browser.test.ts "written anew"
    ;;
  before | after)
    if [[ $1 == before ]]; then
      git diff --name-only $base HEAD -- libraries tools | grep -vE "test|package.json" | xargs git checkout -q $base --
    fi
    LOOK_PICTURES="$RUNNER_TEMP/out/$1" run $sf/node/look.browser.test.ts | tail -80
    ;;
  *) exit 2 ;;
esac
exit 0
