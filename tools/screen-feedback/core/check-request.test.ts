import assert from "node:assert/strict";
import test from "node:test";

import schema from "../schemas/feedback-request.schema.json" with { type: "json" };
import { mistakesIn } from "./check-request.ts";
import {
  type Changes,
  changedRequest,
  type examples,
  questions,
  suggesting,
} from "./fixtures/changed-request.ts";
import { type PageValues, whyUnfit } from "./page-value.ts";

type Expected = Readonly<Record<string, string | undefined>>;
function finds(
  name: keyof typeof examples,
  changes: Changes,
  expected: Expected,
  values: PageValues = {},
): void {
  const tools = ["point", "ellipse", "pen"];
  const found = mistakesIn(changedRequest(name, changes), { tools, values });
  assert.deepEqual(
    found.map(({ place, allowed }) => [place, allowed]),
    Object.entries(expected),
  );
}
const question = "steps[0].questions[0]";

test("the examples have no mistake", () => {
  for (const name of ["approve", "choose", "guide"] as const) {
    finds(name, {}, {});
  }
});

test("a tool has a name that is offered", () => {
  finds(
    "choose",
    { tools: ["point", "pencil", "constructor"] },
    { "tools[1]": "point, ellipse, pen", "tools[2]": "point, ellipse, pen" },
  );
});

test("an id is given once: to an option in its question, to a question and a step in the request", () => {
  finds("choose", { "steps[1].id": "layout" }, { "steps[1].id": undefined });
  finds(
    "guide",
    { "steps[2].questions[1].id": "where" },
    { "steps[2].questions[1].id": undefined },
  );
  finds("guide", { "steps[2].questions[0].id": "join" }, { "steps[2].questions[0].id": undefined });
  for (const kind of ["single-select", "multi-select"] as const) {
    const changes = { [question]: questions[kind], [`${question}.options[2].id`]: "fast" };
    finds("guide", changes, { [`${question}.options[2].id`]: undefined });
  }
});

test("a suggestion is an option of its question", () => {
  const ids = "fast, calm, loud";
  finds(
    "choose",
    { [`${question}.suggestion.answer`]: "grid" },
    { [`${question}.suggestion.answer`]: "table, cards, board" },
  );
  const suggestion = suggesting(["calm", "slow"]);
  finds(
    "choose",
    { [question]: { ...questions["multi-select"], suggestion } },
    { [`${question}.suggestion.answer[1]`]: ids },
  );
});

test("minItems and maxItems leave room for an answer, and a suggestion stays within them", () => {
  const some = (more: object): Changes => ({
    [question]: { ...questions["multi-select"], ...more },
  });
  const answer = `${question}.suggestion.answer`;
  finds("choose", some({ minItems: 3, maxItems: 2 }), { [`${question}.minItems`]: "1 to 2" });
  finds("choose", some({ minItems: 4 }), { [`${question}.minItems`]: "1 to 3" });
  finds("choose", some({ maxItems: 4 }), { [`${question}.maxItems`]: "1 to 3" });
  finds("choose", some({ minItems: 2, suggestion: suggesting(["fast"]) }), { [answer]: "2 to 3" });
  finds("choose", some({ maxItems: 1, suggestion: suggesting(["fast", "calm"]) }), {
    [answer]: "1 to 1",
  });
  finds("choose", some({ minItems: 2, maxItems: 2, suggestion: suggesting(["fast", "calm"]) }), {});
});

test("a number has a range, and its suggestion is a step in it", () => {
  const number = (more: object): Changes => ({ [question]: { ...questions.number, ...more } });
  const range = "a number, at least 0, at most 1, in steps of 0.1 from 0";
  const answer = `${question}.suggestion.answer`;
  finds("choose", number({ min: 1 }), { [`${question}.min`]: "less than 1" });
  finds("choose", number({ min: 2, suggestion: suggesting(5) }), {
    [`${question}.min`]: "less than 1",
  });
  finds("choose", number({ suggestion: suggesting(1.1) }), { [answer]: range });
  finds("choose", number({ suggestion: suggesting(0.25) }), { [answer]: range });
  finds("choose", number({ suggestion: suggesting(0.3) }), {});
});

test("a value has a range, and starts with a setting that it can have", () => {
  const range = "a number, at least 0, at most 40, in steps of 2 from 0";
  finds("choose", { "values.gap.min": 40 }, { "values.gap.min": "less than 40" });
  finds("choose", { "values.gap.start": 42 }, { "values.gap.start": range });
  finds("choose", { "values.gap.start": 13 }, { "values.gap.start": range });
  finds(
    "choose",
    { "values.layout.start": "grid" },
    { "values.layout.start": "table, cards, board" },
  );
});

test("every setting and every tuned name belongs to a value, and fits it", () => {
  const names = "layout, gap";
  const range = "a number, at least 0, at most 40, in steps of 2 from 0";
  for (const place of ["steps[1].sets", "steps[1].before", `${question}.options[1].sets`]) {
    finds("choose", { [place]: { color: "red" } }, { [`${place}.color`]: names });
    finds("choose", { [place]: { gap: 3 } }, { [`${place}.gap`]: range });
    finds("choose", { [place]: { gap: "4" } }, { [`${place}.gap`]: range });
    finds("choose", { [place]: { layout: true } }, { [`${place}.layout`]: "table, cards, board" });
    finds("choose", { [place]: { layout: "cards", gap: 4 } }, {});
  }
  finds("choose", { "steps[1].tunes": ["gap", "color"] }, { "steps[1].tunes[1]": names });
  finds("guide", { "steps[0].tunes": ["constructor"] }, { "steps[0].tunes[0]": undefined });
});

test("what the page hands over can be set and tuned too, and its settings have to fit", () => {
  const handedOver: PageValues = {
    sound: { kind: "switch" },
    ink: { kind: "color" },
    speed: { kind: "number" },
  };
  const good = { "steps[0].sets": { sound: false, ink: "#1f3f8f", speed: 0.7 } };
  finds("guide", { ...good, "steps[0].tunes": ["sound"] }, {}, handedOver);
  const bad = { "steps[0].sets": { sound: "off", ink: "blue", speed: "fast" } };
  finds(
    "guide",
    bad,
    {
      "steps[0].sets.sound": "true, false",
      "steps[0].sets.ink": "# and six digits, each 0 to 9 or a to f",
      "steps[0].sets.speed": "a number",
    },
    handedOver,
  );
  finds(
    "guide",
    { "steps[0].tunes": ["pace"] },
    { "steps[0].tunes[0]": "sound, ink, speed" },
    handedOver,
  );
});

test("a color that is set is written as the schema wants it for the start", () => {
  const color = schema.$defs.value.oneOf.find((one) => one.properties.kind.const === "color");
  const pattern = new RegExp(color?.properties.start.pattern ?? "");
  for (const text of ["#1f3f8f", "#1F3F8F", "#fc0", "1f3f8f", "#1f3f8f0", "#1f3f8g", "blue", ""]) {
    assert.equal(whyUnfit({ kind: "color" }, text) === undefined, pattern.test(text), text);
  }
});
