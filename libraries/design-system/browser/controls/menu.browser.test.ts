import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test("A long menu began above the window, and was wider than a phone.", inBrowser, async (t) => {
  const page = await openExample(t);
  for (const [width, height] of [
    [320, 640],
    [700, 700],
  ] as const) {
    await page.setViewportSize({ width, height });
    const free = await page.evaluate(async () => {
      const { cap, make, openMenu, openScreen }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      await screen.ready;
      screen.host.style.setProperty("--larger", "1.6");
      const rows = Array.from({ length: 12 }, (_, at) => ({
        words: `Place ${at + 1}`,
        choose: () => undefined,
      }));
      const key = cap({ words: "Place" }, () => openMenu(key, "Places", rows));
      const middle = "position: absolute; left: 50%; top: 50%; translate: -50% -50%";
      const place = make("div", { style: middle }, key);
      screen.add(place);
      key.click();
      const menu = place.getRootNode() as ShadowRoot;
      const box = (menu.querySelector(".menu") as Element).getBoundingClientRect();
      screen.remove();
      return [box.left, box.top, innerWidth - box.right, innerHeight - box.bottom];
    });
    const least = Math.min(...free);
    assert.ok(least >= 8, `${width} x ${height}: ${free.join(", ")} px to the edges`);
  }
});
