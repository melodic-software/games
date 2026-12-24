import assert from "node:assert/strict";
import test from "node:test";

import { keepInside } from "./place-beside.ts";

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
