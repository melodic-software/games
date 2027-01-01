import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultTimingWindowSettings,
  type Hold,
  type Judgment,
  type TimingWindowSettings,
  updateHold,
} from "./index.ts";

const swingSeconds = 4;
const ticksPerSecond = 60;
const elapsedSeconds = 1 / ticksPerSecond;
const closenessOfCraneLoad = (tick: number): number =>
  Math.max(0, Math.sin((2 * Math.PI * tick) / ticksPerSecond / swingSeconds));

const settings: TimingWindowSettings = {
  minimumHoldSeconds: 0.25,
  qualityThreshold: 0.9,
  gracePeriodSeconds: 0.2,
};
const firstReadyTick = Math.ceil(
  (Math.asin(settings.qualityThreshold) / (2 * Math.PI)) * swingSeconds * ticksPerSecond,
);
const lastReadyTick = (swingSeconds / 2) * ticksPerSecond - firstReadyTick;
const graceTicks = settings.gracePeriodSeconds * ticksPerSecond;

function holdThrough(from: number, to: number, start: Hold | null = null): Hold {
  let hold = start;
  for (let tick = from; tick <= to; tick += 1) {
    hold = updateHold(
      hold,
      { isHeld: true, quality: closenessOfCraneLoad(tick), elapsedSeconds },
      settings,
    ).hold;
  }
  return hold ?? assert.fail("nothing is held");
}

const release = (hold: Hold | null, from = settings): Judgment | undefined =>
  updateHold(hold, { isHeld: false, quality: 0, elapsedSeconds }, from).judgment;

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

test("a crane load let go before its target is early, over it perfect, and after the grace period late", () => {
  const judgments = [
    firstReadyTick - 1,
    firstReadyTick,
    lastReadyTick,
    lastReadyTick + graceTicks,
    lastReadyTick + graceTicks + 1,
  ].map((tick) => release(holdThrough(1, tick)));
  assert.deepEqual(judgments, ["early", "perfect", "perfect", "perfect", "late"]);
});

test("a load that swings back over its target can be let go perfectly again", () => {
  const nextSwing = swingSeconds * ticksPerSecond + firstReadyTick;
  assert.equal(release(holdThrough(1, nextSwing - 1)), "late");
  assert.equal(release(holdThrough(1, nextSwing)), "perfect");
});

test("a hold that begins over the target is early until it has lasted the minimum time", () => {
  const minimumTicks = settings.minimumHoldSeconds * ticksPerSecond;
  const lastEarlyTick = firstReadyTick + minimumTicks - 2;
  assert.equal(release(holdThrough(firstReadyTick, lastEarlyTick)), "early");
  assert.equal(release(holdThrough(firstReadyTick, lastEarlyTick + 1)), "perfect");
});

test("minimum hold and grace period last the same number of ticks at any tick rate", () => {
  for (let rate = 10; rate <= 240; rate += 1) {
    for (const ticks of [1, 3, 7, 10, 29, 60]) {
      const exact = {
        minimumHoldSeconds: ticks / rate,
        qualityThreshold: 0.5,
        gracePeriodSeconds: ticks / rate,
      };
      let hold: Hold | null = null;
      const keep = (quality: number, count: number) => {
        for (let tick = 0; tick < count; tick += 1) {
          hold = updateHold(hold, { isHeld: true, quality, elapsedSeconds: 1 / rate }, exact).hold;
        }
        return release(hold, exact);
      };
      const judgments = [keep(1, ticks - 1), keep(1, 1), keep(0, ticks), keep(0, 1)];
      const beforeMinimum = ticks === 1 ? undefined : "early";
      assert.deepEqual(
        judgments,
        [beforeMinimum, "perfect", "perfect", "late"],
        `${ticks} ticks at ${rate} Hz`,
      );
    }
  }
});

test("for any signal, progress is full exactly while a release is perfect, and never falls before", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = seededRandom(seed);
    const randomSettings = {
      minimumHoldSeconds: random() * 0.5,
      qualityThreshold: 0.3 + random() * 0.7,
      gracePeriodSeconds: random() * 0.3,
    };
    let hold: Hold | null = null;
    let earlier = 0;
    for (let tick = 0; tick < 200; tick += 1) {
      const input = { isHeld: true, quality: random() ** 4, elapsedSeconds: random() * 0.03 };
      hold = updateHold(hold, input, randomSettings).hold;
      const progress: number = hold?.progress ?? assert.fail("the hold is gone");
      const judgment = release(hold, randomSettings);
      assert.equal(progress === 1, judgment === "perfect", `seed ${seed}, tick ${tick}`);
      assert.ok(progress >= 0 && progress <= 1, `seed ${seed}: ${progress}`);
      assert.ok(judgment !== "early" || progress >= earlier, `seed ${seed}, tick ${tick} fell`);
      earlier = progress;
    }
  }
});

test("progress follows the closeness of the load, and falls back to it once the moment is missed", () => {
  const halfWay = holdThrough(1, Math.floor(firstReadyTick / 2)).progress;
  assert.ok(halfWay > 0.4 && halfWay < 0.7, `${halfWay}`);
  const missedTick = lastReadyTick + graceTicks + 1;
  const missed = holdThrough(1, missedTick).progress;
  const closeness = closenessOfCraneLoad(missedTick) / settings.qualityThreshold;
  assert.ok(Math.abs(missed - closeness) < 1e-12, `${missed}, not ${closeness}`);
});

test("a hold that went through JSON at any tick goes on as if nothing happened", () => {
  const end = lastReadyTick + graceTicks + 1;
  const uninterrupted = holdThrough(1, end);
  for (let tick = 1; tick < end; tick += 1) {
    const restored: Hold = JSON.parse(JSON.stringify(holdThrough(1, tick)));
    assert.deepEqual(holdThrough(tick + 1, end, restored), uninterrupted);
  }
});

test("only the end of a hold is judged, and the next hold starts from nothing", () => {
  const idle = { isHeld: false, quality: 1, elapsedSeconds };
  assert.deepEqual(updateHold(null, idle, settings), { hold: null });
  const held = { ...idle, isHeld: true };
  assert.equal(updateHold(holdThrough(1, firstReadyTick), held, settings).judgment, undefined);
  const { hold } = updateHold(holdThrough(1, firstReadyTick), idle, settings);
  assert.equal(hold, null);
});

test("with a minimum and a threshold of nothing, any release within a hold is perfect", () => {
  const open = { minimumHoldSeconds: 0, qualityThreshold: 0, gracePeriodSeconds: 0 };
  const { hold } = updateHold(null, { isHeld: true, quality: 0, elapsedSeconds: 0 }, open);
  assert.equal(release(hold, open), "perfect");
});

test("the default settings let a person reach all three judgments", () => {
  const judgmentAfter = (...qualities: number[]) => {
    let hold: Hold | null = null;
    for (const quality of qualities) {
      const input = { isHeld: true, quality, elapsedSeconds: 0.3 };
      hold = updateHold(hold, input, defaultTimingWindowSettings).hold;
    }
    return release(hold, defaultTimingWindowSettings);
  };
  assert.deepEqual(
    [judgmentAfter(0.3), judgmentAfter(0.3, 0.9), judgmentAfter(0.3, 0.9, 0.3)],
    ["early", "perfect", "late"],
  );
});
