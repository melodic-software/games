import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { openWithOneTab } from "../core/fixtures/window.ts";
import { forAgent } from "../core/for-agent.ts";
import type { Fact } from "../core/generated/feedback-log.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import example from "../schemas/examples/feedback-log.example.json" with { type: "json" };
import { NotUsable, readLog, writeLog } from "./log-file.ts";

function folderFor(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "log-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("what was exported is read in again without a loss", (t) => {
  const folder = join(folderFor(t), "a", "new one");
  const facts = example.facts as Fact[];
  writeLog(folder, facts);
  assert.deepEqual(readLog(folder), facts);
});

test("a history that is read in elsewhere gives the same requests and answers", async (t) => {
  const folder = join(folderFor(t), "new");
  writeLog(folder, example.facts as Fact[]);
  const { agent } = await openWithOneTab(memoryStorage());
  await agent.import(readLog(folder));
  const requestsIn = (facts: readonly Fact[]): unknown =>
    forAgent({ facts, numberedComments: numbered, places: {} }, () => undefined).requests();
  const { facts, numberedComments: numbered } = await agent.read();
  const page = "https://example.org/parcels";
  assert.deepEqual(requestsIn(facts), [
    {
      id: "cards-1",
      page,
      title: "Layout of the parcel page",
      isFinished: true,
      answers: [
        {
          ask: "layout",
          answer: "cards",
          words: "With the late parcels first.",
          comments: ["c4"],
        },
        { value: "gap", isSkipped: true },
      ],
    },
  ]);
  const again = join(folderFor(t), "again");
  writeLog(again, facts);
  assert.deepEqual(readLog(again), example.facts);
  assert.deepEqual(requestsIn(readLog(again)), requestsIn(facts));
});

test("a log with a request that breaks its own format is refused", (t) => {
  const file = join(folderFor(t), "log.json");
  const log = JSON.stringify(example);
  for (const [right, wrong] of [
    ['"kind":"one"', '"kind":"any"'],
    ['"css":"--card-gap"', '"css":"color"'],
  ] as const) {
    const changed = log.replace(right, wrong);
    assert.notEqual(changed, log);
    writeFileSync(file, changed);
    assert.throws(() => readLog(file), NotUsable);
  }
});

test("an export goes into no folder that has something in it", (t) => {
  const folder = folderFor(t);
  mkdirSync(join(folder, "mine"));
  assert.throws(() => writeLog(folder, []), NotUsable);
  assert.deepEqual(readdirSync(folder), ["mine"]);
});

test("the application may have times of its own kind in its state", (t) => {
  const file = join(folderFor(t), "log.json");
  const order = { created: "yesterday", at: "9999-99-99T99:99:99.999Z" };
  const log = JSON.stringify(example).replace(
    '"now":{',
    `"now":{"order":${JSON.stringify(order)},`,
  );
  assert.notEqual(log, JSON.stringify(example));
  writeFileSync(file, log);
  assert.equal(readLog(file).length, example.facts.length);
});

test("a log with a time that cannot be is refused as a whole, and the message names the time", (t) => {
  const file = join(folderFor(t), "log.json");
  const tomorrow = new Date(Date.now() + 25 * 3_600_000).toISOString();
  for (const time of ["2026-02-30T12:00:00.000Z", "9999-99-99T99:99:99.999Z", tomorrow]) {
    for (const name of ["created", "at"]) {
      const log = JSON.stringify(example);
      const wrong = log.replace(new RegExp(`"${name}":"[^"]*"`), `"${name}":"${time}"`);
      assert.notEqual(wrong, log);
      writeFileSync(file, wrong);
      const saysWhich = (error: Error): boolean =>
        error instanceof NotUsable && error.message.includes(time);
      assert.throws(() => readLog(file), saysWhich);
    }
  }
});

test("another file is no log, and the message says where it differs", (t) => {
  const file = join(folderFor(t), "log.json");
  const read = (text: string): void => {
    writeFileSync(file, text);
    readLog(file);
  };
  assert.throws(() => readLog(file), /cannot be read/);
  assert.throws(() => read("{"), /cannot be read/);
  assert.throws(() => read('{"format":"feedback-log","version":2,"facts":[]}'), /\/version/);
  const [first] = example.facts;
  const link = JSON.stringify({ ...example, facts: [first] });
  assert.throws(() => read(link.replaceAll("https://example.org", "javascript:0;//")), NotUsable);
});
