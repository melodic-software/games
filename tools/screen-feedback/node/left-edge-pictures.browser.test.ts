import assert from "node:assert/strict";
import { chmodSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { cards, comment, pressInSettings } from "./fixtures/stage.ts";

async function shoot(page: Page, name: string): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.waitForTimeout(400);
    const parts = (await page.screenshot()).toString("base64").match(/.{1,20000}/g) ?? [];
    for (const [at, part] of parts.entries()) {
      process.stdout.write(`PICTURE ${name}-${colorScheme} ${at + 1}/${parts.length} ${part}\n`);
    }
  }
}

for (const width of [1280, 390]) {
  test(`pictures at ${width}`, { timeout: 110_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, ask, personFile } = await openLoop(cleanUp);
    const page = await open("/next");
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate((html) => {
      document.body.innerHTML = html;
      const actions = [
        { id: "load", title: "Load" },
        { id: "drop", title: "Delete" },
      ];
      const entries = [
        { id: "a", title: "Dawn", description: "Cold, the lamp is on", actions },
        { id: "b", title: "Noon on the hottest day of the year, with all windows open", actions },
        { id: "c", title: "Storm", actions },
      ];
      const read = () => [
        { id: "one", title: "Saved moments", entries },
        { id: "two", title: "Helpers", entries },
      ];
      const lists = { read, act: () => Promise.resolve() };
      Object.assign(globalThis, { screenFeedback: { lists, subscribe: () => () => undefined } });
    }, cards);
    const person = await personAt(page);
    for (const thing of ["h1", "#north", "#south"]) {
      await comment(page, person, thing);
    }
    await person.press("Send all");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    for (const one of [
      { comment: "c1", status: "done", text: "The title is wider" },
      { comment: "c2", status: "question", text: "How green?" },
    ] as const) {
      await ask({ word: "reply", replies: [one] });
    }
    await person.sees("How green?");
    await person.press("All");
    await person.press("Sort");
    await page.waitForTimeout(400);
    await person.press("Group by status");
    await shoot(page, `list-${width}`);
    await person.press("Page actions");
    await shoot(page, `actions-${width}`);
    await person.press("Page actions");
    await pressInSettings(person, "Themes");
    const folder = dirname(personFile);
    cleanUp.defer(() => chmodSync(folder, 0o755));
    chmodSync(folder, 0o555);
    await person.press("Use the theme Dark green");
    await person.sees("Not saved. Try again.");
    await shoot(page, `theme-${width}`);
    assert.ok(page.url());
  });
}
