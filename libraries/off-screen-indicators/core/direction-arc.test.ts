import assert from "node:assert/strict";
import test from "node:test";

import { defaultArcSettings, directionArcFor } from "./index.ts";

const middleOf = ({ startAngle, endAngle }: ReturnType<typeof directionArcFor>) => ({
  x: Math.cos((startAngle + endAngle) / 2),
  y: Math.sin((startAngle + endAngle) / 2),
});

test("the arc of a car lies on the side it comes from, with straight ahead at the top", () => {
  for (const [bearing, x, y] of [
    [0, 0, -1],
    [Math.PI / 2, 1, 0],
    [Math.PI, 0, 1],
    [-Math.PI / 2, -1, 0],
  ] as const) {
    const middle = middleOf(directionArcFor({ bearing, seconds: 1 }));
    assert.ok(Math.hypot(middle.x - x, middle.y - y) < 1e-9, `bearing ${bearing}`);
  }
});

test("the arc closes in, grows longer and never fades while the car comes nearer", () => {
  const sweepOf = ({ startAngle, endAngle }: ReturnType<typeof directionArcFor>): number =>
    endAngle - startAngle;
  let previous = directionArcFor({ bearing: 1, seconds: defaultArcSettings.horizonSeconds });
  assert.equal(previous.opacity, 0);
  for (let seconds = defaultArcSettings.horizonSeconds - 0.1; seconds > 0; seconds -= 0.1) {
    const arc = directionArcFor({ bearing: 1, seconds });
    assert.ok(arc.radius < previous.radius, `radius at ${seconds} s`);
    assert.ok(sweepOf(arc) > sweepOf(previous), `sweep at ${seconds} s`);
    assert.ok(arc.opacity >= previous.opacity && arc.opacity > 0, `opacity at ${seconds} s`);
    previous = arc;
  }
  assert.equal(previous.opacity, 1);
});

test("a car beyond the horizon is invisible, and one that has arrived keeps the last arc", () => {
  assert.equal(directionArcFor({ bearing: 0, seconds: 60 }).opacity, 0);
  assert.deepEqual(
    directionArcFor({ bearing: 0, seconds: -1 }),
    directionArcFor({ bearing: 0, seconds: 0 }),
  );
});
