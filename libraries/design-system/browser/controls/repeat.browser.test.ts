import assert from "node:assert/strict";
import { test } from "node:test";

import { inBrowser, openControls } from "#open-example.ts";

const drawn = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
for (const kind of ["plain", "frames", "emulated"] as const) {
  test(`repeat ${kind}`, inBrowser, async (t) => {
    const failed: string[] = [];
    const once = async (at: number): Promise<void> => {
      const own = kind === "emulated" ? {} : { scale: 2 + (at + 1) / 1e6 };
      const page = await openControls(t, { set: "light", ...own });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      if (kind === "frames") {
        await page.evaluate(drawn);
      }
      await page.screenshot().catch((error: Error) => {
        failed.push(`${at} ${error.message.slice(0, 90)}`);
      });
      await page.close();
    };
    for (let at = 0; at < 72; at += 12) {
      await Promise.all(Array.from({ length: 12 }, (_, more) => once(at + more)));
    }
    assert.fail(`${kind} failed ${failed.length} times ${failed.slice(0, 3).join()}`);
  });
}
