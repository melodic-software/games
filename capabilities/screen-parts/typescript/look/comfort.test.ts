import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "../example/open-example.ts";

test("Larger letters came only to the screen where they were chosen.", inBrowser, async (t) => {
  const page = await openExample(t);
  const seen = await page.evaluate(async () => {
    const { openScreen, unitOf }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const screens = ["one", "two"].map((name) => openScreen({ name }));
    await Promise.all(screens.map(({ ready }) => ready));
    const units = (): number[] => screens.map(({ host }) => unitOf(host));
    const before = units();
    let during: number[] = [];
    addEventListener("resize", () => {
      during = units();
    });
    screens[0]?.comfort.setSize("largest");
    return { before, during, size: screens[1]?.comfort.size };
  });
  assert.deepEqual(seen, { before: [14, 14], during: [18.48, 18.48], size: "largest" });
  await page.keyboard.press("k");
  const largest = page.getByRole("radio", { name: "Largest" });
  assert.equal(await largest.getAttribute("aria-checked"), "true", "the sheet of keys knows it");
});
