import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { useTool } from "./fixtures/stage.ts";
import { onScreen, type Spot, showModel, startModel } from "./fixtures/turning-model.ts";

const isAfter = process.env["LOOK_SIDE"] === "after";
const folder = join(process.env["LOOK_PICTURES"] ?? "pictures", isAfter ? "after" : "before");
mkdirSync(folder, { recursive: true });
const schemes = ["dark", "light"] as const;
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(folder, `${name}.png`) });
};

const ends: readonly [Spot, Spot] = [
  [-0.6, 0.4, 1],
  [0.5, 0.2, 1],
];
for (const colorScheme of schemes) {
  for (const tool of ["Point", "Rectangle", "Arrow"] as const) {
    test(`${tool} on a model, ${colorScheme}`, { timeout: 90_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { open } = await openLoop(cleanUp);
      const page = await open("/page");
      await page.setViewportSize({ width: 1280, height: 720 });
      const errors: string[] = [];
      page.on("pageerror", ({ message }) => errors.push(message));
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      const person = await personAt(page);
      await startModel(page);
      const name = (view: string): string => `${colorScheme}-${tool.toLowerCase()}-${view}`;
      const [from, to] = [await onScreen(page, ends[0]), await onScreen(page, ends[1])];
      if (tool === "Point") {
        await person.press("Point");
        await person.mark(to.x, to.y);
      } else {
        await useTool(page, person, tool);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
        await page.mouse.move(to.x, to.y);
        await page.mouse.up();
        await person.sees("Add");
      }
      await person.write("Too dark");
      await page.keyboard.press("Control+Enter");
      await person.sees("Sent");
      await person.seesNoLonger("Sending");
      await shoot(page, name("made"));
      await showModel(page, { degrees: -35 });
      await shoot(page, name("turned"));
      await showModel(page, { degrees: 200 });
      await shoot(page, name("far-side"));
      assert.deepEqual(errors, []);
    });
  }
}
