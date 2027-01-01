import assert from "node:assert/strict";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";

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
  await over("Settings");
  await tell("mouse over Settings");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(700);
  await person.goToKey("Point");
  await page.keyboard.press("ArrowRight");
  await tell("key on Rectangle");
  await over("Fold");
  await tell("mouse over Fold");
  await person.press("Settings");
  await page.keyboard.press("Escape");
  await over("Fold");
  await tell("mouse over Fold after the settings");
  t.diagnostic(all.join("\n"));
  assert.ok(all.length > 0);
});
