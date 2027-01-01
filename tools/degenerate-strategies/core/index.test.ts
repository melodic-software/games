import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkDegenerateStrategies,
  type Play,
  type Settings,
  type Simulation,
  startingSettingsAt60Hz,
} from "./index.ts";

type Room = { minute: number; celsius: number; comfortableMinutes: number; weather: number };

const MINUTES_OF_A_DAY = 24 * 60;
const MINUTES_BETWEEN_WEATHER_CHANGES = 180;
const COMFORTABLE_CELSIUS = 20;

const nextRandom = (previous: number): number => (previous * 16_807) % 2_147_483_647;

const roomIn = (outdoorCelsius: (weather: number) => number): Simulation<Room, boolean> => ({
  start: (seed) => ({
    minute: 0,
    celsius: COMFORTABLE_CELSIUS,
    comfortableMinutes: 0,
    weather: nextRandom(nextRandom(seed)),
  }),
  step: (room, isHeating) => {
    room.celsius += (outdoorCelsius(room.weather) - room.celsius) * 0.02 + (isHeating ? 0.6 : 0);
    room.comfortableMinutes += Math.abs(room.celsius - COMFORTABLE_CELSIUS) < 1 ? 1 : 0;
    room.minute += 1;
    if (room.minute % MINUTES_BETWEEN_WEATHER_CHANGES === 0) {
      room.weather = nextRandom(room.weather);
    }
    return room;
  },
  isOver: ({ minute }) => minute >= MINUTES_OF_A_DAY,
  score: ({ comfortableMinutes }) => comfortableMinutes,
});

const changingWeather = roomIn((weather) => (weather % 27) - 8);

const thermostat: Play<Room, boolean> = {
  createSkilledPolicy:
    () =>
    ({ celsius }) =>
      celsius < COMFORTABLE_CELSIUS,
  released: false,
  pressed: true,
};

const check = (room: Simulation<Room, boolean>, settings: Partial<Settings> = {}) =>
  checkDegenerateStrategies(room, thermostat, { ...startingSettingsAt60Hz, ...settings });

test("a timer heats as well as a thermostat while the weather never changes", () => {
  const result = check(roomIn(() => 5));
  assert.ok(result.verdict === "fail", result.verdict);
  assert.equal(result.bestRhythm.dutyCycle, 0.5);
  assert.ok(result.relativeScore > 0.95, `${result.relativeScore}`);
});

test("no timer keeps up with a thermostat once the weather changes", () => {
  const result = check(changingWeather);
  assert.ok(result.verdict === "pass", JSON.stringify(result));
  assert.ok(result.skilledMeanScore > MINUTES_OF_A_DAY / 2, `${result.skilledMeanScore}`);
});

test("doing nothing and never letting go are found without being asked for", () => {
  const noRhythms = { periodTicks: [] };
  const warm = check(
    roomIn(() => 20),
    noRhythms,
  );
  const freezing = check(
    roomIn(() => -10),
    noRhythms,
  );
  assert.ok(warm.verdict === "fail" && freezing.verdict === "fail");
  assert.deepEqual([warm.bestRhythm.dutyCycle, freezing.bestRhythm.dutyCycle], [0, 1]);
});

test("a skilled policy that earns nothing proves nothing", () => {
  assert.equal(check(roomIn(() => 100)).verdict, "inconclusive");
  assert.equal(check(changingWeather, { seeds: [] }).verdict, "inconclusive");
});

test("the limit decides how close to skilled play a rhythm may come", () => {
  const measured = check(changingWeather);
  assert.ok(measured.verdict !== "inconclusive");
  const { relativeScore } = measured;
  assert.equal(check(changingWeather, { maxRelativeScore: relativeScore }).verdict, "pass");
  assert.equal(check(changingWeather, { maxRelativeScore: relativeScore - 0.01 }).verdict, "fail");
});

type Conveyor = { readonly tick: number; readonly stamped: number; readonly spoiled: number };
type Gap = { readonly periodTicks: number; readonly firstTick: number; readonly ticks: number };

const conveyorWith = (gapOf: (seed: number) => Gap) => {
  let gap = gapOf(0);
  const isPartBelow = ({ tick }: Conveyor): boolean => {
    const ticksSinceGap = (tick - gap.firstTick + gap.periodTicks) % gap.periodTicks;
    return ticksSinceGap < gap.ticks;
  };
  const press: Simulation<Conveyor, "up" | "down"> = {
    start: (seed) => {
      gap = gapOf(seed);
      return { tick: 0, stamped: 0, spoiled: 0 };
    },
    step: (state, input) => ({
      tick: state.tick + 1,
      stamped: state.stamped + (input === "down" && isPartBelow(state) ? 1 : 0),
      spoiled: state.spoiled + (input === "down" && !isPartBelow(state) ? 1 : 0),
    }),
    isOver: () => false,
    score: ({ stamped, spoiled }) => stamped - spoiled,
  };
  const play: Play<Conveyor, "up" | "down"> = {
    createSkilledPolicy: () => (state) => (isPartBelow(state) ? "down" : "up"),
    released: "up",
    pressed: "down",
  };
  return { press, play };
};

test("whatever the fixed cycle of a conveyor is, the one rhythm that matches it is named", () => {
  let random = 1;
  const draw = (from: number, to: number): number => {
    random = nextRandom(random);
    return from + (random % (to - from + 1));
  };
  for (let round = 0; round < 200; round += 1) {
    const periodTicks = draw(3, 60);
    const gap = {
      periodTicks,
      firstTick: draw(0, periodTicks - 1),
      ticks: draw(1, periodTicks - 1),
    };
    const { press, play } = conveyorWith(() => gap);
    const matching = {
      periodTicks,
      dutyCycle: gap.ticks / periodTicks,
      phase: (periodTicks - gap.firstTick) / periodTicks,
    };
    const result = checkDegenerateStrategies(press, play, {
      periodTicks: [periodTicks, periodTicks + 1],
      dutyCycles: [matching.dutyCycle, 1 / 3],
      phases: [1 / 7, matching.phase],
      seeds: [1],
      maxTicks: periodTicks * (periodTicks + 1),
      maxRelativeScore: 0.99,
    });
    assert.ok(result.verdict === "fail", JSON.stringify({ gap, result }));
    assert.equal(result.relativeScore, 1, JSON.stringify({ gap, result }));
    assert.equal(result.bestRhythm.periodTicks, periodTicks);
  }
});

test("a rhythm that only fits some seeds is luck, not a strategy", () => {
  const { press, play } = conveyorWith((seed) => ({
    periodTicks: 20,
    firstTick: seed % 2 === 0 ? 0 : 10,
    ticks: 10,
  }));
  const settings = { ...startingSettingsAt60Hz, maxTicks: 400 };
  const verdictWith = (seeds: readonly number[]) =>
    checkDegenerateStrategies(press, play, { ...settings, seeds }).verdict;
  assert.deepEqual([verdictWith([2, 4]), verdictWith([1, 3])], ["fail", "fail"]);
  assert.equal(verdictWith([1, 2, 3, 4]), "pass");
});

test("a score that is no number is refused instead of passing", () => {
  const { press, play } = conveyorWith(() => ({ periodTicks: 2, firstTick: 0, ticks: 1 }));
  const score = ({ stamped, spoiled }: Conveyor): number => (spoiled > 0 ? Number.NaN : stamped);
  assert.throws(
    () => checkDegenerateStrategies({ ...press, score }, play, startingSettingsAt60Hz),
    RangeError,
  );
});
