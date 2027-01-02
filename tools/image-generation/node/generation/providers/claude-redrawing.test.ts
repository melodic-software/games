import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { onlyPrograms, scratch } from "../../fixtures/only-programs.ts";
import { drawingOf, photographing } from "../../fixtures/pretend-claude.ts";
import type { Order } from "../provider.ts";
import { askGenerator, patienceFor } from "../request-image.ts";
import * as claudeRedrawing from "./claude-redrawing.ts";
import { make } from "./claude-redrawing.ts";

const order = (looks: number, deadline?: number): Order => ({
  words: "A paper lantern",
  shape: "3:2",
  references: [],
  weekMustStay: 0,
  forget: false,
  looks,
  workFolder: mkdtempSync(join(scratch, "claude-")),
  signal: AbortSignal.timeout(60_000),
  ...(deadline === undefined ? {} : { deadline }),
});

function claudeSays(context: TestContext, answers: readonly string[]) {
  const { home, asked } = onlyPrograms(context, {
    claude: ([first]) => {
      const {
        appendFileSync,
        existsSync,
        readFileSync: read,
      } = process.getBuiltinModule("node:fs");
      if (first === "auth") {
        return '{"authMethod":"claude.ai"}';
      }
      const { HOME } = process.env;
      const photograph = existsSync("drawing.png") ? read("drawing.png", "utf8") : "";
      appendFileSync(`${HOME}/seen.jsonl`, `${JSON.stringify(photograph)}\n`);
      const turn = read(`${HOME}/seen.jsonl`, "utf8").trim().split("\n").length - 1;
      const result = JSON.parse(read(`${HOME}/answers.json`, "utf8"))[turn];
      return JSON.stringify({ result, modelUsage: { pretend: {} } });
    },
  });
  writeFileSync(join(home, "answers.json"), JSON.stringify(answers));
  return {
    tasks: () => asked("claude").slice(1),
    seen: () => readFileSync(join(home, "seen.jsonl"), "utf8").trim().split("\n"),
  };
}

test("a redrawing is made from its own photograph, as often as it is told", async (context) => {
  context.mock.method(console, "error", () => {});
  const { tasks, seen } = claudeSays(context, [
    drawingOf("one"),
    `- The cord is <missing>\n${drawingOf("two")}`,
    `- The cord is small\n${drawingOf("three")}`,
  ]);
  const { file, source = "", origin } = await make(order(2), photographing);
  assert.deepEqual(
    seen().map((photograph) => /id=\\"(\w+)\\"/.exec(photograph)?.[1]),
    [undefined, "one", "two"],
  );
  assert.deepEqual(
    tasks().map((words) => words.at(-1)),
    ["", "Read", "Read"],
  );
  assert.ok(tasks().every(([, task]) => task?.endsWith("A paper lantern")));
  assert.match(readFileSync(file, "utf8"), /id="three"/);
  assert.match(
    readFileSync(source, "utf8"),
    /id="three"[\s\S]*Look 1\n- The cord is &lt;missing&gt;[\s\S]*Look 2/,
  );
  assert.match(origin, /looked at 2 times,/);
});

test("a redrawing stops when it is content, and keeps the last drawing that loads", async (context) => {
  const said = context.mock.method(console, "error", () => {});
  const endings = [
    { answer: "NOTHING TO CHANGE", ending: /nothing to change/, isLoud: false },
    { answer: drawingOf("broken"), ending: /stopped early/, isLoud: true },
    { answer: "You've hit your usage limit", ending: /stopped early/, isLoud: true },
  ];
  for (const { answer, ending, isLoud } of endings) {
    said.mock.resetCalls();
    const { tasks } = claudeSays(context, [drawingOf("one"), answer]);
    const { file, origin } = await make(order(3), photographing);
    assert.equal(tasks().length, 2);
    assert.match(readFileSync(file, "utf8"), /id="one"/);
    assert.match(origin, ending);
    assert.equal(
      said.mock.calls.some((call) => String(call.arguments[0]).includes("!!!")),
      isLoud,
    );
  }
});

test("each redrawing look names its turn and remaining seconds, and askGenerator scales patience per pass", async (context) => {
  context.mock.method(console, "error", () => {});
  const settings = { models: {}, weekMustStay: 0, forget: false, looks: 3 };
  assert.equal(patienceFor(claudeRedrawing, 600, settings), 2400);

  const { tasks } = claudeSays(context, [
    drawingOf("one"),
    `- Fix proportions\n${drawingOf("two")}`,
    `- Sharpen highlights\n${drawingOf("three")}`,
  ]);
  const deadline = Date.now() + 180_000;
  await make(order(2, deadline), photographing);
  const prompts = tasks().map(([, task]) => task ?? "");
  assert.doesNotMatch(prompts[0] ?? "", /This is look /);
  assert.match(prompts[1] ?? "", /This is look 1 of 2; about (17[5-9]|180) seconds remain\./);
  assert.match(prompts[2] ?? "", /This is look 2 of 2; about (17[5-9]|180) seconds remain\./);

  const { tasks: askedTasks } = claudeSays(context, [
    drawingOf("one"),
    `- Refine edges\n${drawingOf("two")}`,
  ]);
  const place = join(mkdtempSync(join(scratch, "scaled-")), "out");
  await askGenerator(
    {
      generator: claudeRedrawing,
      words: "A paper lantern",
      shape: "3:2",
      references: [],
      settings: { models: {}, weekMustStay: 0, forget: false, looks: 1 },
      patience: 600,
      claimPlace: () => Promise.resolve(place),
    },
    photographing,
  );
  const scaledPrompt = askedTasks()[1]?.[1] ?? "";
  assert.match(scaledPrompt, /This is look 1 of 1; about 1(19[0-9]|200) seconds remain\./);
});
