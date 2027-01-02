import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test("a key that is held ends when the keyboard goes elsewhere", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(() => {
    const { listenWithin, make }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const noted: string[] = [];
    const inside = make("div", {}, make("button", { id: "inside" }, "Inside"));
    listenWithin(inside, [
      {
        keys: ["h"],
        shown: "H",
        does: "Compare",
        group: "Values",
        press: () => noted.push("pressed"),
        letGo: () => noted.push("let go"),
      },
    ]);
    document.body.append(inside, make("button", { id: "outside" }, "Outside"));
    Object.assign(globalThis, { noted });
  });
  await page.locator("#inside").focus();
  await page.keyboard.down("h");
  assert.deepEqual(await page.evaluate("noted"), ["pressed"]);
  await page.locator("#outside").focus();
  await page.keyboard.up("h");
  await page.keyboard.press("h");
  assert.deepEqual(await page.evaluate("noted"), ["pressed", "let go"]);
});
