import assert from "node:assert/strict";
import test from "node:test";

import schema from "../schemas/feedback-request.schema.json" with { type: "json" };
import { type Changes, changedRequest, examples } from "./fixtures/changed-request.ts";
import type { Mistake } from "./mistake.ts";
import { WrongRequest } from "./mistake.ts";
import { RequestNotReadable, readRequest } from "./read-request.ts";
import { wordsForPatterns } from "./schema-mistakes.ts";

const offered = { tools: ["point", "ellipse"] };
function refusalOf(json: string): RequestNotReadable {
  try {
    readRequest(json, offered);
  } catch (error) {
    assert.ok(error instanceof WrongRequest && error instanceof RequestNotReadable);
    return error;
  }
  return assert.fail(`This was read: ${json}`);
}
const refusalAfter = (name: keyof typeof examples, changes: Changes): RequestNotReadable =>
  refusalOf(JSON.stringify(changedRequest(name, changes)));
function refuses(name: keyof typeof examples, changes: Changes, ...expected: Mistake[]): void {
  assert.deepEqual(refusalAfter(name, changes).mistakes, expected);
}
const placesIn = ({ mistakes }: RequestNotReadable): string[] => mistakes.map(({ place }) => place);

const question = "steps[0].questions[0]";
const kinds = "single-select, multi-select, number, text, mark";

test("the examples are read as they are written", () => {
  for (const example of Object.values(examples)) {
    assert.deepEqual(readRequest(JSON.stringify(example), offered), example);
  }
});

test("two mistakes are both named, each in a line, and the text says that nothing was shown", () => {
  const changes = { [`${question}.suggestion.answer`]: "grid", "steps[1].tunes": ["color"] };
  const { message } = refusalAfter("choose", changes);
  assert.deepEqual(message.split("\n"), [
    "Nothing was shown. Correct the feedback request first:",
    `${question}.suggestion.answer: "grid" is no option of this question. Allowed: table, cards, board.`,
    'steps[1].tunes[0]: There is no value "color". Allowed: layout, gap.',
  ]);
  const misshapen = refusalAfter("choose", { title: undefined, "steps[1].tunes": "gap" });
  assert.deepEqual(placesIn(misshapen), ["title", "steps[1].tunes"]);
});

test("what the schema cannot see is only looked for when the schema is satisfied", () => {
  const changes = { title: 5, [`${question}.suggestion.answer`]: "grid" };
  assert.deepEqual(placesIn(refusalAfter("choose", changes)), ["title"]);
});

test("what the page hands over is known to the reader", () => {
  const json = JSON.stringify(changedRequest("guide", { "steps[0].tunes": ["sound"] }));
  assert.deepEqual(placesIn(refusalOf(json)), ["steps[0].tunes[0]"]);
  assert.equal(
    readRequest(json, { ...offered, values: { sound: { kind: "switch" } } }).id,
    "first-visit-1",
  );
});

test("another text than JSON is refused in one line", () => {
  for (const json of ["", "{\n\n  title", "not\nJSON"]) {
    const { message, mistakes } = refusalOf(json);
    assert.equal(message.split("\n").length, 2);
    assert.match(mistakes[0]?.reason ?? "", /not written in JSON/);
  }
  assert.deepEqual(placesIn(refusalOf("[]")), ["the request"]);
});

test("a question is held to its own kind only, and an unknown kind names the allowed ones", () => {
  const markup = "<img src=x onerror=alert(1)>";
  refuses(
    "guide",
    { [`${question}.kind`]: markup },
    { place: `${question}.kind`, reason: `There is no kind "${markup}".`, allowed: kinds },
  );
  refuses(
    "guide",
    { [`${question}.kind`]: undefined },
    { place: `${question}.kind`, reason: "It is missing.", allowed: kinds },
  );
  refuses(
    "guide",
    { [`${question}.kind`]: "constructor" },
    { place: `${question}.kind`, reason: 'There is no kind "constructor".', allowed: kinds },
  );
  const { mistakes } = refusalAfter("guide", { [`${question}.kind`]: "mark" });
  assert.deepEqual(mistakes, [
    {
      place: `${question}.options`,
      reason: "There is no such field here.",
      allowed: "id, question, description, kind",
    },
  ]);
  const number = { id: "a", question: "How much?", kind: "number", min: 0, max: 1 };
  refuses("guide", { [question]: number }, { place: `${question}.step`, reason: "It is missing." });
  assert.deepEqual(refusalAfter("choose", { "values.gap.kind": "switch" }).mistakes, [
    {
      place: "values.gap.kind",
      reason: 'There is no kind "switch".',
      allowed: "number, choice, color",
    },
  ]);
});

test("a page is a URL on the same site", () => {
  const elsewhere = [
    "javascript:alert(1)",
    "https://other.example/",
    "//other.example/",
    "/\\other.example/",
    "/a b",
  ];
  for (const page of elsewhere) {
    const refusal = refusalAfter("guide", { "steps[0].page": page });
    assert.deepEqual(placesIn(refusal), ["steps[0].page"]);
    assert.match(refusal.mistakes[0]?.allowed ?? "", /a URL on the same site/);
  }
});

test("nothing on the page can be written but a custom property and a control attribute", () => {
  for (const css of ["color", "--Gap", "--gap;color", "onclick", "data-other", "style"]) {
    const refusal = refusalAfter("choose", { "values.gap.css": css });
    assert.deepEqual(placesIn(refusal), ["values.gap.css"]);
    assert.match(refusal.mistakes[0]?.allowed ?? "", /a custom property such as/);
  }
});

test("a name that is not allowed is told with its place, in one line", () => {
  assert.deepEqual(placesIn(refusalAfter("guide", { "steps[0].script": "alert(1)" })), [
    "steps[0].script",
  ]);
  const { message } = refusalOf(JSON.stringify({ ...examples.guide, "a\nb": 1 }));
  assert.match(message.split("\n")[1] ?? "", /^\["a\\nb"\]: There is no such field here/);
  const values = { "1x": examples.choose.values.gap };
  assert.deepEqual(placesIn(refusalAfter("choose", { "values.1x": values["1x"] })), ["values.1x"]);
});

test("a step has something to say, to ask or to tune, and points at something", () => {
  const reason = "It needs at least one more field.";
  refuses(
    "guide",
    { "steps[1]": { id: "empty", target: { frame: "iframe" } } },
    { place: "steps[1]", reason, allowed: "text, questions, tunes" },
    { place: "steps[1].target", reason, allowed: "selector, quote" },
  );
});

test("a field with a name of before is refused where it stands", () => {
  const before = {
    "steps[0].at": { selector: "#start" },
    [`${question}.suggest`]: { answer: "approve", why: "It is done." },
    [`${question}.least`]: 1,
    [`${question}.options[1].needs`]: "words",
  };
  for (const [place, value] of Object.entries(before)) {
    assert.deepEqual(placesIn(refusalAfter("approve", { [place]: value })), [place]);
  }
});

function patternsIn(part: unknown): string[] {
  return typeof part === "object" && part !== null
    ? Object.entries(part).flatMap(([name, value]) =>
        name === "pattern" ? [String(value)] : patternsIn(value),
      )
    : [];
}

test("every pattern of the schema is told in words", () => {
  const inSchema = new Set(patternsIn(schema));
  assert.ok(inSchema.size > 0);
  assert.deepEqual(new Set(Object.keys(wordsForPatterns)), inSchema);
  for (const words of Object.values(wordsForPatterns)) {
    assert.doesNotMatch(words, /[\\^$[\]{}*+|]/);
  }
});

test("a long list of steps is read, and one that is too long is refused", () => {
  const stepsOf = (count: number): Changes => ({
    steps: Array.from({ length: count }, (_, at) => ({
      id: `item-${at}`,
      questions: [{ id: `item-${at}`, question: "Keep it?", kind: "text" }],
    })),
  });
  const long = changedRequest("approve", stepsOf(60));
  assert.deepEqual(readRequest(JSON.stringify(long), offered), long);
  assert.deepEqual(placesIn(refusalAfter("approve", stepsOf(61))), ["steps"]);
});
