import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { newCallout } from "../core/callout.ts";
import { newAttachment, withAttachment } from "../core/files.ts";
import { comment, id, sent } from "../core/fixtures/conversation.ts";
import { openWithOneTab } from "../core/fixtures/window.ts";
import type { LogEvent } from "../core/generated/feedback-log.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import example from "../schemas/examples/feedback-log.example.json" with { type: "json" };
import logOfRequest from "../schemas/examples/feedback-log.request.example.json" with {
  type: "json",
};
import { forAgent } from "./for-agent/for-agent.ts";
import { filesOfLog, NotUsable, readLog, writeLog } from "./log-file.ts";

function folderFor(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "log-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("what was exported is read in again without a loss", (t) => {
  const folder = join(folderFor(t), "a", "new one");
  const events = example.events as LogEvent[];
  writeLog(folder, events);
  assert.deepEqual(readLog(folder), events);
});

test("the files come along, under the name that they had", (t) => {
  const folder = folderFor(t);
  const list = join(folder, "a list.txt");
  writeFileSync(list, "one");
  const item = withAttachment(
    comment(1, "See this"),
    newAttachment(id(7), { name: "a list.txt", type: "text/plain" }),
  );
  const events = [sent(1, item)];
  const exported = join(folder, "exported");
  writeLog(exported, events, (file) => (file === id(7) ? list : undefined));
  const [file, ...others] = filesOfLog(exported, readLog(exported));
  assert.deepEqual([file?.id, file?.name, others], [id(7), "a list.txt", []]);
  assert.equal(readFileSync(file?.path ?? "", "utf8"), "one");
});

test("a history that is read in elsewhere gives the same requests and answers", async (t) => {
  const folder = join(folderFor(t), "new");
  writeLog(folder, logOfRequest.events as LogEvent[]);
  const { agent } = await openWithOneTab(memoryStorage());
  await agent.import(readLog(folder));
  const requestsIn = (events: readonly LogEvent[]): unknown =>
    forAgent({ events, numberedComments: numbered, places: {} }, () => undefined).requests();
  const { events, numberedComments: numbered } = await agent.read();
  const page = "https://example.org/parcels";
  assert.deepEqual(requestsIn(events), [
    {
      id: "cards-1",
      page,
      title: "Layout of the parcel page",
      isWithdrawn: true,
      isFinished: true,
      answers: [
        {
          question: "layout",
          answer: "cards",
          text: "With the late parcels first.",
          comments: ["c1"],
        },
        { value: "gap", isSkipped: true },
      ],
    },
  ]);
  const again = join(folderFor(t), "again");
  writeLog(again, events);
  assert.deepEqual(readLog(again), logOfRequest.events);
  assert.deepEqual(requestsIn(readLog(again)), requestsIn(events));
});

test("a log with a request that breaks its own format is refused", (t) => {
  const file = join(folderFor(t), "log.json");
  const log = JSON.stringify(logOfRequest);
  for (const [right, wrong] of [
    ['"kind":"single-select"', '"kind":"any"'],
    ['"css":"--card-gap"', '"css":"color"'],
    ['"commentKinds":', '"types":'],
    ['"questions":', '"asks":'],
    ['"kind":"single-select"', '"kind":"one"'],
    ['"options":[{', '"of":[{'],
    ['"label":"Cards"', '"words":"Cards"'],
    ['"description":"Easiest', '"line":"Easiest'],
    ['"question":"layout"', '"ask":"layout"'],
    ['"text":"With the late', '"words":"With the late'],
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

test("a log of a version that this tool does not know is refused, and the message names both", (t) => {
  const file = join(folderFor(t), "log.json");
  for (const version of [0, 2, "1", undefined]) {
    writeFileSync(file, JSON.stringify({ ...example, version }));
    const says = `is a feedback log of version ${JSON.stringify(version)}. This tool reads version 1.`;
    assert.throws(
      () => readLog(file),
      (error: Error) => error instanceof NotUsable && error.message.includes(says),
    );
  }
});

test("a log that still has a name of before is refused", (t) => {
  const file = join(folderFor(t), "log.json");
  const refuses = (text: string): void => {
    assert.notEqual(text, JSON.stringify(example));
    writeFileSync(file, text);
    assert.throws(() => readLog(file), NotUsable);
  };
  const text = JSON.stringify(example);
  for (const [now, before] of [
    ['"events":', '"facts":'],
    ['"type":"replied"', '"type":"answered"'],
    ['"sf:target":', '"sf:at":'],
    ['"viewport":', '"window":'],
    ['"url":', '"address":'],
  ] as const) {
    refuses(text.replaceAll(now, before));
  }
  refuses(text.replace('"viewport":', '"application":{},"viewport":'));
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
  assert.throws(() => read('{"format":"feedback-log","version":1}'), /events/);
  const [first] = example.events;
  const link = JSON.stringify({ ...example, events: [first] });
  assert.throws(() => read(link.replaceAll("https://example.org", "javascript:0;//")), NotUsable);
});

test("a note of a log from elsewhere links only to pages", (t) => {
  const file = join(folderFor(t), "log.json");
  const readNoteWith = (url: string): void => {
    const note = { text: "Read more", references: [{ name: "More", url }] };
    const callout = newCallout(note, "https://example.org/", "2026-12-01T12:00:00.000Z");
    const events = [{ ...example.events[0], callouts: [callout] }];
    writeFileSync(file, JSON.stringify({ ...example, events }));
    readLog(file);
  };
  assert.doesNotThrow(() => readNoteWith("https://example.org/guide"));
  assert.throws(() => readNoteWith("javascript:alert(1)"), NotUsable);
});
