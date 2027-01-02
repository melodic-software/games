import assert from "node:assert/strict";
import { test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

const folder = `${import.meta.dirname}/../..`;
const drawn = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
for (const kind of ["plain", "frames", "emulated"] as const) {
  test(`repeat ${kind}`, async (t) => {
    const failed: string[] = [];
    const once = async (at: number): Promise<void> => {
      const { openPage } = await onScreen(folder);
      const scale = kind === "emulated" ? undefined : 2;
      const page = await openPage(t, { width: 1366, height: 768, scale });
      if (kind === "frames") {
        await page.evaluate(drawn);
      }
      await page.screenshot().catch((error: Error) => {
        failed.push(`${at} ${error.message.slice(0, 90)}`);
      });
    };
    for (let at = 0; at < 40; at += 4) {
      await Promise.all([0, 1, 2, 3].map((more) => once(at + more)));
    }
    assert.deepEqual([kind, failed.length, failed.slice(0, 4)], [kind, -1, []]);
  });
}
