import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";

const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };
function takeToolAway(): void {
  document.querySelector("[data-screen-feedback]")?.remove();
}
function putTool(words: string): void {
  const host = document.createElement("div");
  host.dataset.screenFeedback = "tool";
  host.attachShadow({ mode: "closed" }).innerHTML = `<button>${words}</button>`;
  document.body.append(host);
}

test("who waits for a key sees it also when the tool is renewed meanwhile", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const page = await (await newProfile("chromium", cleanUp)).newPage();
  await page.evaluate(putTool, "Old");
  const person = await personAt(page);
  await person.seesKey("Old");
  const waits = person.seesKey("New");
  await person.look(() => undefined);
  await page.evaluate(takeToolAway);
  await setTimeout(200);
  await page.evaluate(putTool, "New");
  assert.equal(await waits, undefined);
});
