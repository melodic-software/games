import assert from "node:assert/strict";
import { test } from "node:test";

import { plannedOption, plannedQuestion, planWith } from "../node/fixtures/prepared-round.ts";
import { answerTo, optionsOf, type Verdict } from "./answer.ts";
import { hasVerdict, openPlaces } from "./navigation.ts";
import { wordsAt } from "./plan.ts";

const today = plannedOption("today", { isToday: true });
const [ripples, glints, orange] = ["ripples", "glints", "orange"].map((id) => plannedOption(id));
const round = planWith(
  plannedQuestion([today, ripples, glints].filter((one) => one !== undefined)),
  plannedQuestion(
    [orange].filter((one) => one !== undefined),
    "frog",
  ),
);
function placesWith(verdicts: Readonly<Record<string, Verdict>>, plan = round) {
  const answer = answerTo(plan, "owner", null);
  for (const own of optionsOf(answer)) {
    own.verdict = verdicts[own.id] ?? null;
  }
  return openPlaces(plan, (place) => hasVerdict(answer, place));
}
const atWater = (option: string) => ({ question: "water", option });

test("What is still open in a question comes before the next question", () => {
  const places = placesWith({ glints: "no" });
  assert.deepEqual(places.stepFrom("answering", atWater("glints")), {
    to: "option",
    place: atWater("ripples"),
  });
  assert.deepEqual(
    placesWith({ glints: "no", ripples: "yes" }).stepFrom("answering", atWater("ripples")),
    { to: "question", question: "frog" },
  );
});

test("After the last answer comes the result, and the only open option asks for its answer", () => {
  const all = { ripples: "yes", glints: "no", orange: "almost" } as const;
  assert.deepEqual(placesWith(all).stepFrom("answering", atWater("glints")), { to: "result" });
  assert.deepEqual(placesWith(all).stepFrom("start", atWater("ripples")), { to: "result" });
  const { orange: _open, ...others } = all;
  const last = { question: "frog", option: "orange" };
  assert.deepEqual(placesWith(others).stepFrom("answering", last), { to: "words" });
});

test("A round begins at the first option that is open, never at how it is today", () => {
  assert.deepEqual(placesWith({}).begin, atWater("ripples"));
  assert.deepEqual(placesWith({ ripples: "no" }).firstOf("water"), atWater("glints"));
});

test("A round with one question goes straight to its options", () => {
  const [water] = round.questions;
  assert.ok(water);
  const places = placesWith({}, planWith(water));
  assert.deepEqual(places.stepFrom("start", places.begin), {
    to: "option",
    place: atWater("ripples"),
  });
});

test("The words about an option described calm water while the pictures showed a storm.", () => {
  const own = plannedOption("a", { about: "Flat.", aboutAt: { wind: "High waves." } });
  assert.deepEqual(
    [undefined, "calm", "wind"].map((moment) => wordsAt(own, moment)),
    ["Flat.", "Flat.", "High waves."],
  );
});
