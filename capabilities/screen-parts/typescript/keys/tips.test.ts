import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "../example/open-example.ts";
import { tipOf } from "./tips.ts";

test("a tip says what a picture on a key means, and which key does the same", () => {
  const seen = { name: "How to play", words: " ", key: "H" };
  assert.deepEqual(tipOf(seen), { name: "How to play", key: "H" });
});

test("A tip said again what stood on the key.", () => {
  assert.equal(tipOf({ name: "Menu", words: "\n Menu ", key: "Esc" }), undefined);
  assert.equal(tipOf({ name: "", words: "Ready", key: "R" }), undefined);
});

test("The browser showed a tip of its own beside ours.", inBrowser, async (t) => {
  const page = await openExample(t);
  const middle = page.getByRole("button", { name: "Middle" });
  const tip = page.locator(".tip");
  await middle.hover();
  await tip.waitFor();
  assert.equal(await tip.locator("span").textContent(), "Middle");
  assert.equal(await middle.getAttribute("title"), null);
  assert.equal(await middle.getAttribute("aria-label"), "Middle");
  await page.mouse.move(700, 20);
  await tip.waitFor({ state: "hidden" });
});
