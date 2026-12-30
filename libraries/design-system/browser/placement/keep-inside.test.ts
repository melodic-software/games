import assert from "node:assert/strict";
import test from "node:test";

import { keepInside, placeBeside } from "./place-beside.ts";

const room = { left: 0, top: 20, right: 1000, bottom: 600 };

function topOf(offsetTop: number, offsetHeight: number): string {
  const card = { offsetTop, offsetHeight, style: { top: "" } };
  keepInside(card as unknown as HTMLElement, { room, gap: 16 });
  return card.style.top;
}

test("a card that grew moves up only as far as it must", () => {
  assert.equal(topOf(100, 200), "100px", "it fits where it is");
  assert.equal(topOf(500, 200), "384px", "its foot stays above the edge");
  assert.equal(topOf(0, 200), "36px", "its head stays below the edge");
  assert.equal(topOf(300, 900), "36px", "one that is too high begins at the top");
});

test("A card above its thing grew down over it, although there was room above.", () => {
  const phone = { left: 0, top: 0, right: 360, bottom: 740 };
  const key = { left: 189, right: 337, top: 500, bottom: 566 };
  const head = { left: 0, right: 360, top: 0, bottom: 140 };
  const foot = { left: 0, right: 360, top: 690, bottom: 740 };
  const card = { offsetWidth: 296, offsetHeight: 123, offsetTop: 0, style: { top: "" } };
  const node = card as unknown as HTMLElement;
  placeBeside(node, { things: [key, head, foot], room: phone, gap: 8 });
  assert.equal(card.style.top, "369px", "it stands above the key");
  Object.assign(card, { offsetTop: 369, offsetHeight: 200 });
  keepInside(node, { room: phone, gap: 8 });
  assert.equal(card.style.top, "292px", "its foot stays where it was");
});
