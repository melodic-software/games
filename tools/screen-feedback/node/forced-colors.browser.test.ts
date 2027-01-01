import assert from "node:assert/strict";
import { test } from "node:test";

import { asked, commentOnRow } from "./fixtures/asked.ts";
import { inBrowser } from "./fixtures/callouts.ts";
import { stageWith, useTool } from "./fixtures/stage.ts";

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
  await commentOnRow(stage, "Too dark");
  const field = await person.look(
    (root) => root.activeElement && getComputedStyle(root.activeElement).borderTopStyle,
  );
  assert.equal(field, "solid");
});

test(
  "with the colors of the system, the chosen row and the handles are still seen",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page, ask } = await stageWith(cleanUp, "<h1>Orders</h1>");
    await ask({ word: "set", scope: "user", name: "windows.panel", value: { place: "right" } });
    await useTool(page, person, "Rectangle");
    await person.mayMark();
    await page.mouse.move(100, 200);
    await page.mouse.down();
    await page.mouse.move(300, 320, { steps: 4 });
    await page.mouse.up();
    await person.write("Too empty");
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    await person.press("1");
    await person.sees("Send now");
    await page.emulateMedia({ forcedColors: "active" });
    const seen = await person.look((root) => {
      const styleOf = (selector: string, part?: string): CSSStyleDeclaration =>
        getComputedStyle(root.querySelector(selector) ?? root.host, part);
      return {
        row: styleOf(".thread[aria-current='true']").outlineStyle,
        handle: styleOf(".handle:not(.whole)", "::before").outlineStyle,
        isEdgeSeen:
          styleOf(".zone-edge:not([hidden])", "::before").backgroundColor !==
          styleOf(".desk").backgroundColor,
      };
    });
    assert.deepEqual(seen, { row: "solid", handle: "solid", isEdgeSeen: true });
  },
);
