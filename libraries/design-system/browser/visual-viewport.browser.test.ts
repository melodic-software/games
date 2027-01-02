import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test("a layer ends above the keyboard of a phone until it is let go of", inBrowser, async (t) => {
  const page = await openExample(t);
  const insets = await page.evaluate(() => {
    const { endsAboveKeyboard, make }: typeof import("./index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const seen = globalThis.visualViewport as VisualViewport;
    const layer = make("div");
    const insetWhen = (height: number, scale: number): string => {
      Object.defineProperty(seen, "height", { value: height, configurable: true });
      Object.defineProperty(seen, "scale", { value: scale, configurable: true });
      seen.dispatchEvent(new Event("resize"));
      return layer.style.getPropertyValue("--screen-inset");
    };
    const insetWhenMoved = (offsetTop: number): string => {
      Object.defineProperty(seen, "offsetTop", { value: offsetTop, configurable: true });
      seen.dispatchEvent(new Event("scroll"));
      return layer.style.getPropertyValue("--screen-inset");
    };
    const letGo = endsAboveKeyboard(layer);
    const whileHeld = [
      insetWhen(innerHeight, 1),
      insetWhen(innerHeight - 200, 1),
      insetWhenMoved(50),
      insetWhenMoved(0),
      insetWhen(innerHeight / 2, 2),
      insetWhen(innerHeight - 200, 1),
    ];
    letGo();
    return [...whileHeld, insetWhen(innerHeight - 300, 1)];
  });
  assert.deepEqual(insets, ["", "0 0 200px", "0 0 150px", "0 0 200px", "", "0 0 200px", ""]);
});
