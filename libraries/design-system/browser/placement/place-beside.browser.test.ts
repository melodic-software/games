import assert from "node:assert/strict";
import test from "node:test";

import { inBrowser, openExample } from "#open-example.ts";

test(
  "A card that got narrower wrapped its words and covered its neighbor.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    const { card, neighbors } = await page.evaluate(async () => {
      const { make, openScreen, placeBeside }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      await screen.ready;
      const node = make("div", {}, "The lamp stands beside the door. ".repeat(12));
      node.style.cssText =
        "position: absolute; width: max-content; max-width: 400px; overflow: auto";
      const inner = make("div", { style: "width: 400px; max-width: 100%" }, node.textContent ?? "");
      node.replaceChildren(inner);
      screen.add(node);
      const others = [
        { left: 300, right: 800, top: 100, bottom: 500 },
        { left: 0, right: 300, top: 200, bottom: 500 },
      ];
      placeBeside(node, {
        things: [{ left: 20, right: 60, top: 20, bottom: 60 }],
        room: { left: 0, right: 800, top: 0, bottom: 500 },
        gap: 10,
        clear: others,
        least: { width: 200, height: 100 },
      });
      const { left, right, top, bottom } = node.getBoundingClientRect();
      return { card: { left, right, top, bottom }, neighbors: others };
    });
    const covered = neighbors.filter(
      ({ left, right, top, bottom }) =>
        card.right > left && card.left < right && card.bottom > top && card.top < bottom,
    );
    assert.deepEqual(covered, [], JSON.stringify(card));
    assert.ok(card.top >= 0 && card.right - card.left < 400, JSON.stringify(card));
  },
);

test("A card that was placed again went back to its first lines.", inBrowser, async (t) => {
  const page = await openExample(t);
  const { before, after, highest } = await page.evaluate(async () => {
    const { make, openScreen, placeBeside }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const node = make("div", {}, "The lamp stands beside the door. ".repeat(60));
    node.style.cssText = "position: absolute; width: 400px; overflow: auto";
    screen.add(node);
    const place = (): number =>
      placeBeside(node, {
        things: [{ left: 20, right: 60, top: 20, bottom: 60 }],
        room: { left: 0, right: 800, top: 0, bottom: 500 },
        gap: 10,
        clear: [{ left: 0, right: 800, top: 200, bottom: 500 }],
        least: { width: 200, height: 100 },
      });
    place();
    node.scrollTop = node.scrollHeight;
    const before = node.scrollTop;
    place();
    return { before, after: node.scrollTop, highest: node.scrollHeight - 480 };
  });
  assert.ok(before > highest, `${before} of ${highest}`);
  assert.equal(after, before);
});
