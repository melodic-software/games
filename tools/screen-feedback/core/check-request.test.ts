import assert from "node:assert/strict";
import test from "node:test";

import schema from "../schemas/feedback-request.schema.json" with { type: "json" };
import { mistakesIn } from "./check-request.ts";
import {
  asks,
  type Changes,
  changedRequest,
  type examples,
  suggesting,
} from "./fixtures/changed-request.ts";
import { type PageValues, whyUnfit } from "./page-value.ts";

type Expected = Readonly<Record<string, string | undefined>>;
function finds(
  name: keyof typeof examples,
  changes: Changes,
  expected: Expected,
  handedOver?: PageValues,
): void {
  const found = mistakesIn(changedRequest(name, changes), handedOver);
  assert.deepEqual(
    found.map(({ place, allowed }) => [place, allowed]),
    Object.entries(expected),
  );
}
const ask = "steps[0].asks[0]";

test("the examples have no mistake", () => {
  for (const name of ["approve", "choose", "guide"] as const) {
    finds(name, {}, {});
  }
});

test("an id is given once: to an option in its question, to a question and a step in the request", () => {
  finds("choose", { "steps[1].id": "layout" }, { "steps[1].id": undefined });
  finds("guide", { "steps[2].asks[1].id": "where" }, { "steps[2].asks[1].id": undefined });
  finds("guide", { "steps[2].asks[0].id": "join" }, { "steps[2].asks[0].id": undefined });
  for (const kind of ["one", "some"] as const) {
    const changes = { [ask]: asks[kind], [`${ask}.of[2].id`]: "fast" };
    finds("guide", changes, { [`${ask}.of[2].id`]: undefined });
  }
});

test("a suggestion is an option of its question", () => {
  const ids = "fast, calm, loud";
  finds(
    "choose",
    { [`${ask}.suggest.answer`]: "grid" },
    {
      [`${ask}.suggest.answer`]: "table, cards, board",
    },
  );
  const suggest = suggesting(["calm", "slow"]);
  finds("choose", { [ask]: { ...asks.some, suggest } }, { [`${ask}.suggest.answer[1]`]: ids });
});

test("least and most leave room for an answer, and a suggestion stays within them", () => {
  const some = (more: object): Changes => ({ [ask]: { ...asks.some, ...more } });
  const answer = `${ask}.suggest.answer`;
  finds("choose", some({ least: 3, most: 2 }), { [`${ask}.least`]: "1 to 2" });
  finds("choose", some({ least: 4 }), { [`${ask}.least`]: "1 to 3" });
  finds("choose", some({ most: 4 }), { [`${ask}.most`]: "1 to 3" });
  finds("choose", some({ least: 2, suggest: suggesting(["fast"]) }), { [answer]: "2 to 3" });
  finds("choose", some({ most: 1, suggest: suggesting(["fast", "calm"]) }), { [answer]: "1 to 1" });
  finds("choose", some({ least: 2, most: 2, suggest: suggesting(["fast", "calm"]) }), {});
});

test("a number has a range, and its suggestion is a step in it", () => {
  const number = (more: object): Changes => ({ [ask]: { ...asks.number, ...more } });
  const range = "a number, at least 0, at most 1, in steps of 0.1 from 0";
  const answer = `${ask}.suggest.answer`;
  finds("choose", number({ min: 1 }), { [`${ask}.min`]: "less than 1" });
  finds("choose", number({ min: 2, suggest: suggesting(5) }), { [`${ask}.min`]: "less than 1" });
  finds("choose", number({ suggest: suggesting(1.1) }), { [answer]: range });
  finds("choose", number({ suggest: suggesting(0.25) }), { [answer]: range });
  finds("choose", number({ suggest: suggesting(0.3) }), {});
});

test("a value has a range, and starts with a setting that it can have", () => {
  const range = "a number, at least 0, at most 40, in steps of 2 from 0";
  finds("choose", { "values.gap.min": 40 }, { "values.gap.min": "less than 40" });
  finds("choose", { "values.gap.start": 42 }, { "values.gap.start": range });
  finds("choose", { "values.gap.start": 13 }, { "values.gap.start": range });
  finds(
    "choose",
    { "values.layout.start": "grid" },
    {
      "values.layout.start": "table, cards, board",
    },
  );
});

test("every setting and every tuned name belongs to a value, and fits it", () => {
  const names = "layout, gap";
  const range = "a number, at least 0, at most 40, in steps of 2 from 0";
  for (const place of ["steps[1].sets", "steps[1].before", `${ask}.of[1].sets`]) {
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
