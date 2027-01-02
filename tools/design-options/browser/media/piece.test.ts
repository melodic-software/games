import assert from "node:assert/strict";
import { test } from "node:test";

import { plannedShow } from "../../node/fixtures/prepared-round.ts";
import { closerTo, copyAt, inFile, inView, percentOf, shareOf } from "./piece.ts";

const isNear = (one: number, other: number): boolean => Math.abs(one - other) < 1e-9;

test("A spot moved when a picture was shown whole instead of in part.", () => {
  const piece = { left: 0.2, top: 0.1, width: 0.5, height: 0.4 };
  const seen = [0.25, 0.5] as const;
  const [right, down] = inView(inFile(seen, piece), piece);
  assert.ok(isNear(right, 0.25) && isNear(down, 0.5));
  assert.deepEqual(percentOf(seen, piece), [32.5, 30]);
  assert.deepEqual(percentOf([-1, 2], piece), [0, 90]);
  assert.ok(isNear(shareOf([32.5, 30], piece)[0], 0.25));
  const part = { left: 0.3, top: 0.2, width: 0.2, height: 0.2 };
  assert.equal(closerTo(part, piece).zoom, 2);
});

test("A small background asks for the smallest copy that is not too small", () => {
  assert.equal(copyAt(plannedShow("a"), 200), "/shows/a?width=320");
  assert.equal(copyAt(plannedShow("a"), 9000), "/shows/a?width=1600");
  assert.equal(copyAt(plannedShow("a", { widths: [] }), 200), "/shows/a");
  assert.equal(copyAt(plannedShow("a", { kind: "video" }), 200), undefined);
});
