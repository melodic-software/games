import assert from "node:assert/strict";
import { test } from "node:test";

import { asked, commentOnRow } from "./fixtures/asked.ts";
import { inBrowser } from "./fixtures/callouts.ts";

test("with the colors of the system, edges and states are still seen", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const stage = await asked(cleanUp, "choose");
  const { person, page } = stage;
  await page.emulateMedia({ forcedColors: "active" });
  await person.press("Cards");
  const seen = await person.look((root) => {
    const probe = root.appendChild(document.createElement("i"));
    probe.style.cssText = "forced-color-adjust: none; background: Highlight; color: Canvas";
    const { backgroundColor: highlight, color: canvas } = getComputedStyle(probe);
    probe.remove();
    const styleOf = (selector: string): CSSStyleDeclaration =>
      getComputedStyle(root.querySelector(selector) ?? root.host);
    return {
      panelIsFilled: styleOf(".desk").backgroundColor === canvas,
      edges: [".desk", ".request .cap", ".request .lever"].map(
        (selector) => styleOf(selector).borderTopStyle,
      ),
      areLit: [".request .lever-cap", ".desk .quiet[aria-pressed='true']"].map(
        (selector) => styleOf(selector).backgroundColor === highlight,
      ),
    };
  });
  assert.deepEqual(seen, {
    panelIsFilled: true,
    edges: ["solid", "solid", "solid"],
    areLit: [true, true],
  });
  await person.press("Next");
  await person.sees("Set the space until it feels right.");
  const edgeOfNumber = await person.look((root) => {
    const field = root.querySelector(".request .number-window");
    return field && getComputedStyle(field).borderTopStyle;
  });
  assert.equal(edgeOfNumber, "solid");
  await commentOnRow(stage, "Too dark");
  const field = await person.look(
    (root) => root.activeElement && getComputedStyle(root.activeElement).borderTopStyle,
  );
  assert.equal(field, "solid");
});
