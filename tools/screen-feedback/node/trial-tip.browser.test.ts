import assert from "node:assert/strict";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { comment } from "./fixtures/stage.ts";

test("measure what removes the box of the tooltip", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { open } = await openLoop(cleanUp);
  const page = await open("/page");
  await page.setViewportSize({ width: 1280, height: 800 });
  const person = await personAt(page);
  await person.seesKey("Settings");
  const all: string[] = [];
  const tell = async (name: string): Promise<void> => {
    for (const wait of [100, 300, 100, 500]) {
      await page.waitForTimeout(wait);
      const now = await person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".tip")].map((tip) => {
          const { display, visibility, opacity, position, left, top } = getComputedStyle(tip);
          const box = tip.getBoundingClientRect();
          const host = root.host.getBoundingClientRect();
          const hostStyle = getComputedStyle(root.host);
          return [
            tip.matches(":popover-open"),
            tip.textContent,
            tip.parentNode === root,
            tip.isConnected,
            display,
            visibility,
            opacity,
            position,
            left,
            top,
            [box.x, box.y, box.width, box.height].join(" "),
            tip.offsetWidth,
            "host",
            root.host.matches(":popover-open"),
            hostStyle.display,
            [host.x, host.y, host.width, host.height].join(" "),
            tip.style.cssText,
          ].join(" | ");
        }),
      );
      all.push(`${name}: ${now.join(" ## ")}`);
    }
  };
  const over = async (name: string): Promise<void> => {
    await person.goToKey(name);
    const at = await person.look((root) => {
      const focused = root.activeElement?.getBoundingClientRect() ?? new DOMRect();
      return { x: focused.x + 8, y: focused.y + 8 };
    });
    await page.mouse.move(at.x, at.y, { steps: 3 });
  };
  const row = async (name: string, isPressed: boolean): Promise<void> => {
    if (isPressed) {
      await person.press(name);
    }
    const at = await person.look((root) => {
      const one = root.querySelector(".menu-row, .open-not-sent")?.getBoundingClientRect();
      const { x, y, width, height } = one ?? new DOMRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
    await page.mouse.move(at.x, at.y, { steps: 3 });
  };
  await row("Place", true);
  await tell("row without a comment");
  await page.keyboard.press("Escape");
  await comment(page, person, "#save");
  await over("Fold");
  await tell("Fold with a comment");
  await row("Place", true);
  await tell("row with a comment");
  const rules = await person.look((root) => {
    const tip = root.querySelector(".tip");
    const found: string[] = [];
    const walk = (list: CSSRuleList): void => {
      for (const rule of list) {
        if (rule instanceof CSSStyleRule && tip?.matches(rule.selectorText)) {
          found.push(rule.cssText.replaceAll(/\s+/g, " "));
        }
        if ("cssRules" in rule) {
          walk(rule.cssRules as CSSRuleList);
        }
      }
    };
    for (const sheet of root.adoptedStyleSheets) {
      walk(sheet.cssRules);
    }
    return found;
  });
  all.push(...rules.map((rule) => `row rule: ${rule}`));
  t.diagnostic(all.join("\n"));
  assert.ok(all.length > 0);
});
