import assert from "node:assert/strict";
import { test } from "node:test";

import { fieldFaults, heldFaults } from "@melodic-software/browser-fixtures/forced-colors.ts";
import { fullFieldFaults } from "@melodic-software/browser-fixtures/full-field.ts";

import { allRules } from "../core/settings.ts";
import { asked, commentOnRow } from "./fixtures/asked.ts";
import { inBrowser } from "./fixtures/callouts.ts";
import { cards, comment, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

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
      edges: [".desk", ".request .button", ".request .radio-group"].map(
        (selector) => styleOf(selector).borderTopStyle,
      ),
      isLit: styleOf(".request .radio-group-thumb").backgroundColor === highlight,
    };
  });
  assert.deepEqual(seen, { panelIsFilled: true, edges: ["solid", "solid", "solid"], isLit: true });
  await commentOnRow(stage, "Too dark");
  const field = await person.look(
    (root) => root.activeElement && getComputedStyle(root.activeElement).borderTopStyle,
  );
  assert.equal(field, "solid");
});

test("In the colors of the system a held key could hardly be read.", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const stage = await asked(cleanUp, "choose");
  const { person, page } = stage;
  await commentOnRow(stage, "Too dark");
  assert.deepEqual(await fullFieldFaults(page, person.look), []);
  assert.deepEqual(await fieldFaults(page, person.look), []);
  assert.deepEqual(await heldFaults(page, person.look), []);
});

test("In the colors of the system a held row could hardly be read.", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { person, page, ask } = await stageWith(cleanUp, cards);
  await comment(page, person, "#north");
  await person.press("Send all");
  const [{ id }] = (await ask({ word: "listen" })).batches;
  await ask({ word: "ack", batch: id });
  const reply = { comment: "c1", status: "question", text: "How wide?" } as const;
  await ask({ word: "reply", replies: [reply] });
  await person.sees("How wide?");
  for (const step of ["", "Settings", "Themes"]) {
    if (step) {
      await person.press(step);
    }
    assert.deepEqual(await heldFaults(page, person.look), [], `after "${step}"`);
  }
});

test(
  "with the colors of the system, the chosen row and the handles are still seen",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page, ask } = await stageWith(cleanUp, "<h1>Orders</h1>");
    await ask({ word: "set", scope: "user", name: "windows.panel", value: { position: "right" } });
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
          styleOf(".pane-edge:not([hidden])", "::before").backgroundColor !==
          styleOf(".desk").backgroundColor,
      };
    });
    assert.deepEqual(seen, { row: "solid", handle: "solid", isEdgeSeen: true });
  },
);

test(
  "with the colors of the system, each key that is off has the same color",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, page, ask } = await stageWith(cleanUp, "<h1>Orders</h1>");
    await person.press("Settings");
    const canBeOff = allRules.filter(
      ([name, rule]) =>
        name.startsWith("controls.") &&
        "oneOf" in rule &&
        rule.oneOf.some((one) => one.const === "off"),
    );
    for (const [name] of canBeOff) {
      await ask({ word: "set", scope: "user", name, value: "off" });
    }
    await page.emulateMedia({ forcedColors: "active" });
    const look = () =>
      person.look((root) => {
        const probe = root.appendChild(document.createElement("i"));
        probe.style.cssText = "forced-color-adjust: none; color: GrayText; background: Highlight";
        const { color: gray, backgroundColor: highlight } = getComputedStyle(probe);
        probe.remove();
        const keys = [...root.querySelectorAll("button")].filter((one) => one.checkVisibility());
        const isGray = (one: HTMLElement): boolean => {
          const { color, backgroundColor, opacity } = getComputedStyle(one);
          const shown = one.ariaPressed === "true" ? backgroundColor : color;
          return shown === gray && opacity === "1";
        };
        const switched = keys.filter((one) => one.ariaDisabled === "true");
        const disabled = keys.filter((one) => one.disabled);
        const isOff = (one: HTMLElement): boolean => one.matches(":disabled, [aria-disabled=true]");
        const lit = keys.filter((one) => one.ariaPressed === "true" && !isOff(one));
        return {
          lit: [...new Set(lit.map((one) => getComputedStyle(one).backgroundColor === highlight))],
          kinds: [switched.length > 5, disabled.length > 0],
          others: [...switched, ...disabled].filter((one) => !isGray(one)).map((one) => one.title),
        };
      });
    const wanted = { lit: [true], kinds: [true, true], others: [] };
    assert.deepEqual(await valueAtLast(look, wanted), wanted);
  },
);
