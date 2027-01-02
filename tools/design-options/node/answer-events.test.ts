import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { answerTo, type DesignAnswer, optionIn } from "../core/answer.ts";
import type { DesignRoundEvent } from "../core/generated/design-round-event.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import { openEvents } from "./answer-events.ts";
import { plannedOption, plannedQuestion, planWith } from "./fixtures/prepared-round.ts";

const ripples = { question: "water", option: "ripples" };
const plan = planWith(
  plannedQuestion([
    plannedOption("today", { isToday: true }),
    plannedOption("ripples", { name: "Ripples" }),
    plannedOption("glints", { name: "Glints" }),
  ]),
);

function listen(rest: number) {
  const heard: ToolEvent[] = [];
  const file = "/answers/frog-1.json";
  const tell = (one: ToolEvent) => heard.push(one);
  const events = openEvents({ plan, file, pauseMilliseconds: rest, tell });
  const start = answerTo(plan, "owner", null);
  events.begin(start);
  return { heard, events, start };
}
function changed(answer: DesignAnswer, own: object): DesignAnswer {
  const next = structuredClone(answer);
  Object.assign(optionIn(next, ripples) ?? {}, own);
  return next;
}

test("Every letter that somebody typed was told as events.", async () => {
  const { heard, events, start } = listen(40);
  events.hear(changed(start, { words: "Too" }));
  events.hear(changed(start, { words: "Too many rings." }));
  assert.equal(heard.length, 0);
  await pause(80);
  assert.deepEqual(
    heard.map(({ text }) => text),
    ["Ripples, no answer yet. “Too many rings.” (What does the water look like? 0 of 2 answered)"],
  );
});

test("A choice is told at once, with the words that were still resting", () => {
  const { heard, events, start } = listen(60_000);
  const words = changed(start, { words: "Too many rings.", keep: "The outer one." });
  events.hear(words);
  events.hear(changed(words, { verdict: "no" }));
  const [first, ...others] = heard;
  assert.deepEqual([first?.name, others], ["design-round.answered", []]);
  assert.match(first?.text ?? "", /^Ripples: No\. “Too many rings\.” Keep: “The outer one\.”/);
  const example = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../schemas/examples/design-round-event.example.json"),
      "utf8",
    ),
  ) as DesignRoundEvent;
  assert.deepEqual(Object.keys(first?.data ?? {}), Object.keys(example));
  assert.deepEqual(first?.data, {
    ...ripples,
    round: "frog-1",
    verdict: "no",
    answered: 1,
    of: 2,
    isFinished: false,
    file: "/answers/frog-1.json",
  });
});

test("Words that were still resting are told before the end, and nothing is told twice", () => {
  const { heard, events, start } = listen(60_000);
  const words = changed(start, { words: "Too many rings." });
  events.hear(words);
  events.hear({ ...words, isFinished: true, words: "The frogs are too small." });
  assert.deepEqual(
    heard.map(({ name }) => name),
    ["design-round.answered", "design-round.answered", "design-round.finished"],
  );
  const last = events.close();
  assert.equal(heard.length, 3);
  assert.equal(last.text, "Frog Hop, round 1 is closed, finished, 0 of 2 answered.");
});

test("What was said on another day is not told again", () => {
  const { heard, events, start } = listen(60_000);
  const before = changed(start, { verdict: "yes", words: "This one." });
  events.begin(before);
  events.hear(changed(before, { wasPlayed: true }));
  events.close();
  assert.deepEqual(heard, []);
});

test("Nobody was told what was said about an option that the round no longer has.", () => {
  const { heard, events, start } = listen(60_000);
  const foam = { ...optionIn(start, ripples), id: "foam", name: "Foam" };
  const sky = { ...optionIn(start, ripples), id: "red", name: "Red", verdict: "almost" };
  const [water] = start.questions;
  const answer = {
    ...start,
    questions: [
      { ...water, options: [...(water?.options ?? []), { ...foam, words: "Softer." }] },
      { id: "sky", question: "Which sky?", options: [sky] },
    ],
  } as DesignAnswer;
  events.hear(answer);
  assert.deepEqual(
    heard.map(({ text }) => text),
    [
      "Foam, a removed option. “Softer.” (What does the water look like? 0 of 2 answered)",
      "Red, a removed option: Almost. (Which sky? 0 of 2 answered)",
    ],
  );
  assert.deepEqual(heard[1]?.data, {
    question: "sky",
    option: "red",
    round: "frog-1",
    verdict: "almost",
    answered: 0,
    of: 2,
    isFinished: false,
    file: "/answers/frog-1.json",
  });
  events.close();
  assert.equal(heard.length, 2);
});
