import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import { onScreen } from "./fixture-browser.ts";

const { inBrowser, openPage } = await onScreen(join(import.meta.dirname, "fixtures/lamp"));

test("An error on a page was put down to another test.", inBrowser, async () => {
  const ends: (() => Promise<void>)[] = [];
  const view = { width: 640, height: 480, page: "index.html" };
  const page = await openPage({ after: (tidy) => ends.push(tidy) }, view);
  const broken = page.waitForEvent("pageerror");
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("The lamp is broken.");
    });
  });
  await broken;
  const [end] = ends;
  await assert.rejects(end?.() ?? Promise.resolve(), /The lamp is broken\./);
  assert.ok(page.isClosed());
});
