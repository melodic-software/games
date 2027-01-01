import assert from "node:assert/strict";
import test from "node:test";

import { CameraImpulse, type Impulse, type ImpulseOffset } from "./camera-impulse.ts";

const settings = {
  pitchRadians: { peak: 0.1, decayRate: 2 },
  heightMeters: { peak: 0.5, decayRate: 4 },
  fieldOfViewDegrees: { peak: 20, decayRate: 8 },
};
const coupling: Impulse = { pitch: 1, height: -1, fieldOfView: 0.5 };

function assertClose(actual: ImpulseOffset, expected: ImpulseOffset): void {
  for (const channel of ["pitchRadians", "heightMeters", "fieldOfViewDegrees"] as const) {
    const gap = Math.abs(actual[channel] - expected[channel]);
    assert.ok(gap <= 1e-9, `${channel}: ${actual[channel]} is not ${expected[channel]}`);
  }
}

test("coupling a wagon jolts the cab at once, and each channel fades at its own rate", () => {
  const cab = new CameraImpulse(settings);
  cab.apply(coupling);
  assertClose(cab.offset(1), { pitchRadians: 0.1, heightMeters: -0.5, fieldOfViewDegrees: 10 });
  cab.advance(0.5);
  assertClose(cab.offset(1), {
    pitchRadians: 0.1 / Math.E,
    heightMeters: -0.5 / Math.E ** 2,
    fieldOfViewDegrees: 10 / Math.E ** 4,
  });
});

test("a slow and a fast display fade a jolt alike", () => {
  const [slow, fast] = [new CameraImpulse(settings), new CameraImpulse(settings)];
  slow.apply(coupling);
  fast.apply(coupling);
  slow.advance(0.5);
  for (let image = 0; image < 50; image += 1) {
    fast.advance(0.01);
  }
  assertClose(fast.offset(1), slow.offset(1));
});

test("a second jolt adds to what is left of the first", () => {
  const [both, first, second] = [
    new CameraImpulse(settings),
    new CameraImpulse(settings),
    new CameraImpulse(settings),
  ];
  both.apply(coupling);
  first.apply(coupling);
  both.advance(0.1);
  first.advance(0.1);
  both.apply({ pitch: -0.4 });
  second.apply({ pitch: -0.4 });
  for (const impulse of [both, first, second]) {
    impulse.advance(0.2);
  }
  const [one, other] = [first.offset(1), second.offset(1)];
  assertClose(both.offset(1), {
    pitchRadians: one.pitchRadians + other.pitchRadians,
    heightMeters: one.heightMeters + other.heightMeters,
    fieldOfViewDegrees: one.fieldOfViewDegrees + other.fieldOfViewDegrees,
  });
});

test("no channel moves when camera motion is off or after a reset", () => {
  const cab = new CameraImpulse(settings);
  const isStill = (scale: number): boolean =>
    Object.values(cab.offset(scale)).every((value) => value === 0);
  cab.apply(coupling);
  assert.ok(isStill(0));
  assert.ok(!isStill(1));
  cab.reset();
  assert.ok(isStill(1));
});
