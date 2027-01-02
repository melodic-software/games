import assert from "node:assert/strict";
import test from "node:test";

import { house, listFiles, readText } from "../repository.ts";

const sharedRule = "libraries/design-system/browser/overlay/overlay.css";
const exceptions: Readonly<Record<string, string>> = {
  "libraries/design-system/browser/controls/forced-colors.css :focus-visible, .takes-ring:has(:focus-visible)":
    "In forced colors the system says the color, and the same rule draws the ring.",
  "tools/screen-feedback/browser/launcher.css button:focus-visible":
    "This key stands on a page before the styles of the design system are loaded.",
  "tools/screen-feedback/browser/dock/dock.css .docked[data-held]":
    "It shows the window that a hand moves. Nothing in it has the focus meanwhile.",
  "tools/screen-feedback/browser/dock/dock.css .landing":
    "It shows where the window will land, and is never focused.",
  "tools/screen-feedback/browser/dock/dock.css .dock-goal":
    "It shows a place for the window that a hand moves, and is never focused.",
  "libraries/image-comparison/browser/image-comparison.css .pane-cross":
    "It shows the same spot in each picture, and is never focused.",
  "tools/design-options/browser/navigation/navigation.css .round > :is(.overview, .beside, .stage, .playing, .result)":
    "A whole view gets the focus only from a script, so that the next Tab starts there.",
  "tools/image-generation/browser/ranking/page.css .result":
    "The whole result gets the focus only from a script, so that the arrow keys scroll it.",
  "tools/image-generation/browser/review/page.css .ending":
    "The last page gets the focus only from a script, so that the next Tab starts there.",
};

interface Found {
  readonly selector: string;
  readonly body: string;
}
const rulesIn = (style: string): Found[] =>
  [...style.replaceAll(/\/\*.*?\*\//gs, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(
    ([, selector = "", body = ""]) => ({ selector: selector.trim().replaceAll(/\s+/g, " "), body }),
  );
const drawsARing = ({ selector, body }: Found): boolean =>
  (/:focus/.test(selector.replaceAll(/:not\([^()]*\)/g, "")) &&
    /(?<![\w-])(?:outline|box-shadow|border)[\w-]*\s*:/.test(body)) ||
  /(?<![\w-])(?:outline|box-shadow|border)[\w-]*\s*:[^;]*var\(--(?:sheet-|slot-)?focus\)/.test(
    body,
  ) ||
  /(?<![\w-])outline(?:-style|-width)?\s*:\s*(?:none|0(?:px)?)\s*(?:!important\s*)?(?:;|$)/.test(
    body,
  );

test("a ring is found by each color that is made for it", () => {
  for (const color of ["focus", "sheet-focus", "slot-focus"]) {
    const [rule] = rulesIn(`.held { outline: 2px solid var(--${color}); }`);
    assert.ok(rule && drawsARing(rule), color);
  }
});

test("a ring is found that somebody takes away, in each way to write it", () => {
  for (const words of [
    "outline: none;",
    "outline: 0",
    "outline: 0px;",
    "outline: none !important;",
    "outline-style: none;",
    "outline-width: 0;",
  ]) {
    const [rule] = rulesIn(`.held { ${words} }`);
    assert.ok(rule && drawsARing(rule), words);
  }
});

test("every ring around what has the focus comes from one rule", () => {
  const styles = listFiles(house).filter((path) => path.endsWith(".css") && path !== sharedRule);
  const found = styles.flatMap((path) =>
    rulesIn(readText(house, path))
      .filter(drawsARing)
      .map(({ selector }) => `${path} ${selector}`),
  );
  assert.deepEqual(new Set(found), new Set(Object.keys(exceptions)));
});
