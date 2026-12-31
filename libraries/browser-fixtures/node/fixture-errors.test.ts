import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import test from "node:test";

import { chromium } from "playwright-core";

import { onScreen } from "./fixture-browser.ts";

const { openPage } = await onScreen(join(import.meta.dirname, "fixtures/lamp"));

class FakeTab extends EventEmitter {
  async close(): Promise<void> {}
  setDefaultTimeout(): void {}
  async addInitScript(): Promise<void> {}
  async goto(): Promise<void> {}
}

test("an error on one tab fails only the test that opened it", async (t) => {
  const browser = { newPage: async () => new FakeTab(), close: async () => {} };
  t.mock.method(chromium, "launch", async () => browser);
  const openFor = async () => {
    const ends: (() => Promise<void>)[] = [];
    const view = { width: 640, height: 480, page: "index.html" };
    const page = await openPage({ after: (tidy) => ends.push(tidy) }, view);
    return { page: page as unknown as FakeTab, end: async () => await ends[0]?.() };
  };
  const [broken, sound] = [await openFor(), await openFor()];
  broken.page.emit("pageerror", new Error("The lamp is broken."));
  await assert.rejects(broken.end(), /The lamp is broken\./);
  await sound.end();
});
