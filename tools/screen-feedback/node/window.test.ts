import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { chromium } from "playwright-core";

import { headedBrowserWindow } from "./window.ts";

test("nothing of a browser that is gone outlives the session", async (t) => {
  let isCleanedUp = false;
  const browser = Object.assign(new EventEmitter(), {
    contexts: () => [{ pages: () => [], newPage: () => Promise.reject(new Error("No page.")) }],
    async close() {
      await setImmediate();
      isCleanedUp = true;
    },
  });
  t.mock.method(chromium, "connect", async () => browser);
  const window = headedBrowserWindow({
    build: async () => ({ names: { ask: "", hear: "", world: "" }, world: "" }),
    openTab: () => assert.fail("No page was opened."),
    changed: () => undefined,
  });
  await assert.rejects(window.show("http://localhost", "the browser"), /No page/);
  browser.emit("disconnected");
  await window.close();
  assert.equal(isCleanedUp, true);
});
