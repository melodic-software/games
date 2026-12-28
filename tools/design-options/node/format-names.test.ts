import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { openFormats } from "@melodic-software/command-runner/schema-validation.ts";

import { keepAnswers } from "./answer-files.ts";

const repository = dirname(dirname(dirname(import.meta.dirname)));
const formats = await openFormats(repository, { checksEach: false });
const home = mkdtempSync(join(tmpdir(), "design-format-names-"));
after(() => rmSync(home, { recursive: true, force: true }));

const exampleOf = (name: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, `../schemas/examples/${name}.example.json`), "utf8"),
  );

function saved(name: string, document: object): string {
  const file = join(home, `${name}.json`);
  writeFileSync(file, JSON.stringify(document));
  return file;
}

for (const [old, today, example] of [
  ["look-answer", "design-answer", "design-answer"],
  ["look-round", "design-round", "design-round"],
  ["look-talk", "design-round-message", "design-round-message.begin"],
] as const) {
  test(`${old}/1 loads as ${today}/1`, () => {
    const document = exampleOf(example);
    const older = saved(`${example}.old`, { ...document, format: old });
    const opened = formats.open(older, `${today}/1`);
    assert.equal(opened.format, today);
    assert.deepEqual(opened, formats.open(saved(example, document), `${today}/1`));
  });
}

test("a kept answer and a sent one of before are read as today", async () => {
  const answer = exampleOf("design-answer");
  const readBack = async (format: string) => {
    const folder = join(home, format);
    const answers = keepAnswers({ folder, round: answer.round });
    const { visit } = await answers.open();
    await answers.save({ visit, knows: [], answer: { ...answer, format } });
    const sent = JSON.parse(readFileSync(join(folder, `${answer.round}.json`), "utf8"));
    writeFileSync(
      join(folder, `${answer.round}.json`),
      JSON.stringify({ ...answer, format }),
    );
    return { sent, kept: (await answers.open()).answer };
  };
  const before = await readBack("look-answer");
  assert.deepEqual(before, await readBack("design-answer"));
  assert.deepEqual([before.sent.format, before.kept?.format], ["design-answer", "design-answer"]);
});
