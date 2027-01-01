import assert from "node:assert/strict";
import { test } from "node:test";

import { checkTimeToReact, type Hazard, type Simulation, startingSettingsAt60Hz } from "./index.ts";

type LiftDoor = {
  readonly tick: number;
  readonly chimesAt: number;
  readonly shutsAt: number;
  readonly isReopened: boolean;
};
type Button = "untouched" | "open";

const nextRandom = (previous: number): number => (previous * 16_807) % 2_147_483_647;

const liftWith = (warningTicksOf: (seed: number) => number): Simulation<LiftDoor, Button> => ({
  start: (seed) => {
    const chimesAt = nextRandom(nextRandom(seed + 1)) % 500;
    const shutsAt = chimesAt + warningTicksOf(seed);
    return { tick: 0, chimesAt, shutsAt, isReopened: false };
  },
  step: (door, button) => ({
    ...door,
    tick: door.tick + 1,
    isReopened: door.isReopened || (button === "open" && door.tick >= door.chimesAt),
  }),
  isOver: ({ tick, shutsAt, isReopened }) => tick >= shutsAt || isReopened,
});

const closingDoor: Hazard<LiftDoor, Button> = {
  isVisible: ({ tick, chimesAt }) => tick >= chimesAt,
  isAvoided: ({ isReopened }) => isReopened,
  inputBeforeResponse: "untouched",
  response: "open",
};

const seedsOf = (outcomes: Partial<ReturnType<typeof checkTimeToReact>["seeds"]>) => ({
  avoided: [],
  tooLate: [],
  neverVisible: [],
  avoidedWithoutResponse: [],
  unresolved: [],
  ...outcomes,
});

const settings = { reactionTicks: 15, seeds: [1, 2, 3, 4], maxTicks: 1000 };
const { seeds } = settings;

test("a chime long before the door shuts leaves time, a late one names every seed", () => {
  const verdicts = [30, 5].map((warningTicks) =>
    checkTimeToReact(
      liftWith(() => warningTicks),
      closingDoor,
      settings,
    ),
  );
  assert.deepEqual(verdicts, [
    { verdict: "pass", seeds: seedsOf({ avoided: seeds }) },
    { verdict: "fail", seeds: seedsOf({ tooLate: seeds }) },
  ]);
});

test("the door is reached exactly when the reaction takes less time than the warning", () => {
  const warningTicksOf = (seed: number): number => 1 + (nextRandom(seed * 31) % 40);
  const manySeeds = Array.from({ length: 200 }, (_, index) => index + 1);
  for (const reactionTicks of [0, 1, 10, 25, 39]) {
    const result = checkTimeToReact(liftWith(warningTicksOf), closingDoor, {
      reactionTicks,
      seeds: manySeeds,
      maxTicks: 1000,
    });
    assert.deepEqual(
      result.seeds,
      seedsOf({
        avoided: manySeeds.filter((seed) => warningTicksOf(seed) > reactionTicks),
        tooLate: manySeeds.filter((seed) => warningTicksOf(seed) <= reactionTicks),
      }),
      `${reactionTicks} ticks`,
    );
  }
});

const withoutChime = (lift: Simulation<LiftDoor, Button>, silentSeeds: readonly number[]) => ({
  ...lift,
  start: (seed: number): LiftDoor => {
    const door = lift.start(seed);
    return silentSeeds.includes(seed) ? { ...door, chimesAt: Number.POSITIVE_INFINITY } : door;
  },
});

test("a seed without a chime is named as no proof, and hides no late one", () => {
  const lift = withoutChime(
    liftWith((seed) => (seed === 4 ? 5 : 30)),
    [2],
  );
  const check = (chosen: readonly number[]) =>
    checkTimeToReact(lift, closingDoor, { ...settings, seeds: chosen });
  assert.deepEqual(check([1, 2, 3]), {
    verdict: "inconclusive",
    seeds: seedsOf({ avoided: [1, 3], neverVisible: [2] }),
  });
  assert.deepEqual(check([1, 2, 4]), {
    verdict: "fail",
    seeds: seedsOf({ avoided: [1], neverVisible: [2], tooLate: [4] }),
  });
  assert.equal(check([]).verdict, "inconclusive");
});

test("a person who is safe from the start has still not seen a chime", () => {
  const lift = withoutChime(
    liftWith(() => 30),
    startingSettingsAt60Hz.seeds,
  );
  const standsInside = { ...closingDoor, isAvoided: () => true };
  assert.deepEqual(checkTimeToReact(lift, standsInside, startingSettingsAt60Hz), {
    verdict: "inconclusive",
    seeds: seedsOf({ neverVisible: startingSettingsAt60Hz.seeds }),
  });
});

test("a door that opens again by itself proves nothing about the button", () => {
  const lift = liftWith(() => 30);
  const selfOpening: typeof lift = {
    ...lift,
    step: (door, button) => ({
      ...lift.step(door, button),
      isReopened: door.tick > door.chimesAt + 20,
    }),
  };
  assert.deepEqual(checkTimeToReact(selfOpening, closingDoor, settings), {
    verdict: "inconclusive",
    seeds: seedsOf({ avoidedWithoutResponse: seeds }),
  });
});

test("a run that is cut off before the door shuts is no proof of a late chime", () => {
  const lift = liftWith(() => 30);
  const maxTicks = lift.start(1).chimesAt + 10;
  assert.deepEqual(checkTimeToReact(lift, closingDoor, { ...settings, seeds: [1], maxTicks }), {
    verdict: "inconclusive",
    seeds: seedsOf({ unresolved: [1] }),
  });
});

test("an answer proves nothing when the run ends before the door would have shut without it", () => {
  const lift = liftWith(() => 30);
  const { chimesAt, shutsAt } = lift.start(1);
  const outcomesWith = (maxTicks: number) =>
    checkTimeToReact(lift, closingDoor, { ...settings, seeds: [1], maxTicks });
  assert.deepEqual(outcomesWith(chimesAt + 20), {
    verdict: "inconclusive",
    seeds: seedsOf({ unresolved: [1] }),
  });
  assert.equal(outcomesWith(shutsAt).verdict, "pass");
});
