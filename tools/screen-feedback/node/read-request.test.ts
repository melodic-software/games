import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { WrongRequest } from "../core/mistake.ts";
import { type Options, requestOf } from "./read-request.ts";

const folder = mkdtempSync(join(tmpdir(), "read-request-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const fileWith = (name: string, text: string): string => {
  const path = join(folder, name);
  writeFileSync(path, text);
  return path;
};
const exampleOfRequest = join(
  import.meta.dirname,
  "../schemas/examples/feedback-request.approve.example.json",
);
const requestWithPencil = JSON.stringify({
  ...JSON.parse(readFileSync(exampleOfRequest, "utf8")),
  tools: ["point", "pencil"],
});

const wrong: readonly {
  readonly words: readonly string[];
  readonly says: RegExp;
  readonly written?: string;
  readonly options?: Options;
}[] = [
  { words: ["reply", "c1"], says: /in-progress, done, declined, question/ },
  { words: ["reply", "c1", "finished"], says: /in-progress, done, declined, question/ },
  { words: ["reply", "2", "done"], says: /key, such as c1, not "2"/ },
  { words: ["progress", " "], says: /Say what you do/ },
  { words: ["reply", "c1", "done", "It", "is", "wider"], says: /in quotes/ },
  {
    words: ["reply"],
    written: '[{"comment":"c1","status":"done"},{"comment":"c2"}',
    says: /\[\{"comment":"c1"/,
  },
  {
    words: ["reply"],
    written: '[{"comment":"c1","status":"done"},{"comment":"c2"}]',
    says: /with c2/,
  },
  {
    words: ["reply"],
    written: '[{"comment":"c1","status":"done","words":"It is wider"}]',
    says: /no "words"/,
  },
  {
    words: ["reply"],
    written: '[{"comment":"c1","status":"done","text":["It is wider"]}]',
    says: /text for c1/,
  },
  { words: ["reply"], written: "[null]", says: /looks like/ },
  { words: ["ack"], says: /in the answer of listen/ },
  { words: ["open"], says: /http:\/\/localhost/ },
  { words: ["open", "localhost:5173"], says: /http:\/\/localhost/ },
  { words: ["listen"], options: { timeout: "soon" }, says: /--timeout is a whole number/ },
  { words: ["find"], says: /key, such as c1, not "undefined"/ },
  { words: ["find", "c1"], options: { screenshot: "." }, says: /is there already/ },
  { words: ["set"], says: /set textSize 120/ },
  { words: ["set", "font", "page"], options: { scope: "page" }, says: /repository, user/ },
  { words: ["lisen"], says: /--help/ },
  { words: ["listen"], options: { agent: " " }, says: /--agent is a name such as Planner/ },
  { words: ["listen"], options: { agent: "x".repeat(41) }, says: /at most 40 letters/ },
  { words: ["withdraw"], says: /Say which request/ },
  { words: ["withdraw", "c1 c2"], says: /called by its id/ },
  { words: ["request"], says: /feedback-request\.choose/ },
  {
    words: ["request"],
    written: requestWithPencil,
    says: /tools\[1\]: There is no tool "pencil"\. Allowed: point, rectangle, ellipse, arrow, pen\./,
  },
  {
    words: ["request"],
    written: "{}",
    says: /Nothing was shown.*title: It is missing.*steps: It is missing/s,
  },
];
for (const [at, { words, says, written, options = {} }] of wrong.entries()) {
  test(`a wrong request says what is right: ${words.join(" ")}, ${says.source}`, async () => {
    const files = written === undefined ? [] : [fileWith(`${at}.json`, written)];
    await assert.rejects(
      async () => requestOf([...words, ...files], options),
      (error) => error instanceof WrongRequest && says.test(error.message),
    );
  });
}
