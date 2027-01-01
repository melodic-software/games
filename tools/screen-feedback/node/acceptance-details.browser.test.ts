import assert from "node:assert/strict";
import { test } from "node:test";

import { drivenAt, dropNoise, looks, marked, unfolded } from "./fixtures/acceptance.ts";

const wide390 = { viewport: { width: 390, height: 844 } };
const allLooks = {
  ...looks,
  "390-mouse": wide390,
  "390-forced": { ...wide390, forcedColors: "active", colorScheme: "light" },
} as const;
const seenIn = `(root) => {
  const seen = (one) => {
    if (!one) return "none";
    const own = one.getBoundingClientRect();
    let [top, bottom] = [Math.max(0, own.top), Math.min(innerHeight, own.bottom)];
    for (let at = one.parentElement; at; at = at.parentElement) {
      if (getComputedStyle(at).overflowY !== "visible") { const r = at.getBoundingClientRect(); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
    }
    return Math.round(Math.max(0, bottom - top)) + " of " + Math.round(own.height);
  };
  const field = [...root.querySelectorAll(".desk textarea")].find((one) => one.checkVisibility() && !one.closest(".unseen"));
  const details = root.querySelector(".with-details .details, .editor-body .details");
  const scrolled = ["editor-body", "with-details"].map((name) => name + " " + Math.round(root.querySelector("." + name)?.scrollTop ?? -1));
  return "field " + seen(field) + ", first detail " + seen(details?.querySelector("li")) + ", details " + seen(details) + ", scrolled " + scrolled.join(", ");
}`;
const seen = { toString: () => seenIn } as unknown as (root: ShadowRoot) => string;
const line = "The title is easy to miss";

for (const [name, options] of Object.entries(allLooks)) {
  test(`words beside open details at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `details-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note, write } = run;
    await unfolded(run);
    const toggled = async (when: string): Promise<void> => {
      await press("Details");
      await page.waitForTimeout(600);
      note(`OPEN ${when}: ${await person.look(seen)}`);
      await run.shot(when);
      await press("Details");
      await page.waitForTimeout(300);
      note(`CLOSED ${when}: ${await person.look(seen)}`);
    };
    for (const hasFile of [false, true]) {
      for (const lines of [1, 2, 4]) {
        const when = `${lines} lines${hasFile ? " and a file" : ""}`;
        await step(`written ${when}`, async () => {
          await marked(run, "#open");
          await page.keyboard.insertText(Array.from({ length: lines }, () => line).join("\n"));
          if (hasFile) {
            await person.look(dropNoise);
            await page.waitForTimeout(1500);
          }
        });
        await toggled(when);
        for (let round = 2; round <= (lines === 2 ? 6 : 2); round += 1) {
          await toggled(`${when} again ${round}`);
        }
        await step(`written on ${when}`, async () => {
          await press("Details");
          await page.waitForTimeout(400);
          await press("Comment");
          await write(" and more");
          note(`WRITTEN ON ${when}: ${await person.look(seen)}`);
        });
        await step(`added ${when}`, () => press("Add"));
      }
    }
    assert.deepEqual(run.failed(), []);
  });
}
