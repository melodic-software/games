import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlannedOption } from "../../core/plan.ts";
import { plannedOption, plannedQuestion, plannedShow } from "../../node/fixtures/prepared-round.ts";
import { hangingOf } from "./image-layout.ts";

const today = plannedOption("today", {
  isToday: true,
  shows: [plannedShow("now", { isLive: true })],
});
const namesOf = (own: PlannedOption): readonly (readonly string[])[] =>
  hangingOf(plannedQuestion([today, own]), own, undefined).map((place) =>
    place.map(({ name }) => name),
  );
const [drawn, live, more] = [
  plannedShow("drawn"),
  plannedShow("live", { isLive: true }),
  plannedShow("more"),
];

test("Of three pictures and today, today takes the place of the running game while a key is held", () => {
  assert.deepEqual(namesOf(plannedOption("a", { shows: [drawn, live, more] })), [
    ["drawn"],
    ["live", "Without this change"],
    ["more"],
  ]);
  assert.deepEqual(namesOf(today), [["now"]]);
});

test("One picture alone left most of the page empty.", () => {
  assert.deepEqual(namesOf(plannedOption("a", { shows: [live] })), [
    ["live", "Without this change"],
    ["Without this change"],
  ]);
  assert.deepEqual(namesOf(plannedOption("a", { shows: [drawn, live] })).at(-1), [
    "Without this change",
  ]);
});
