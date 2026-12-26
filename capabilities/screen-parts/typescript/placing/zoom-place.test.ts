import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "../example/open-example.ts";

test("What was made larger went away from its middle.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(async () => {
    const parts: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const screen = parts.openScreen({ name: "map", isOnTop: true });
    const place = parts.openZoomPlace();
    place.node.style.cssText = "width: 400px; height: 300px; pointer-events: auto";
    screen.add(place.node, ...place.keys);
    await screen.ready;
    place.show(parts.make("div", { class: "map" }), { width: 800, height: 300 });
  });
  const wide = (): Promise<number> =>
    page.locator(".map").evaluate((one) => Math.round(one.getBoundingClientRect().width));
  const larger = page.getByRole("button", { name: "Larger" });
  const smaller = page.getByRole("button", { name: "Smaller" });
  assert.equal(await wide(), 400, "first it is seen whole");
  assert.ok(await smaller.isDisabled());
  await larger.click();
  assert.equal(await wide(), 600);
  assert.equal(await page.locator(".zoom-place").evaluate((one) => one.scrollLeft), 100);
  await smaller.click();
  assert.equal(await wide(), 400);
});
