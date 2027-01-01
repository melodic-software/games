import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Socket } from "node:net";
import test from "node:test";

import { Ajv2020 } from "ajv/dist/2020.js";
import jsonld from "jsonld";

import example from "../schemas/examples/feedback-log.example.json" with { type: "json" };
import schema from "../schemas/feedback-log.schema.json" with { type: "json" };
import { namespace, newComment } from "./annotation.ts";
import type { NewCallout } from "./callout.ts";
import { claim, comment, page, savePath } from "./fixtures/conversation.ts";
import { openWithOneTab } from "./fixtures/window.ts";
import type { FeedbackLog } from "./generated/feedback-log.ts";
import { memoryStorage } from "./memory-storage.ts";
import { aboutCallout, aboutTool, answerTo } from "./own-targets.ts";

const fits = new Ajv2020({ allowUnionTypes: true }).compile(schema);

function exampleWith(path: string, change: (part: Record<string, unknown>) => void): unknown {
  const copy = structuredClone(example);
  const part = path.split(".").reduce<unknown>((one, name) => Object(one)[name], copy);
  assert.ok(part, `The example has nothing at ${path}.`);
  change(part as Record<string, unknown>);
  return copy;
}

const first = "events.1.batch.first.items.0";
const action = `${first}.target.0.state.sf:snapshot.actions`;
const mistakes: [string, unknown][] = [
  [
    "a goal that names no mark",
    exampleWith(`${first}.body.7`, (goal) => {
      assert.equal(goal.purpose, "editing");
      delete goal["sf:target"];
    }),
  ],
  [
    "a frame that does not say which one it is",
    exampleWith(`${first}.target.0.scope.0`, (frame) => {
      delete frame.selector;
    }),
  ],
  [
    "a question without words",
    exampleWith("events.4.reply", (question) => {
      assert.equal(question["sf:status"], "question");
      question.body = [];
    }),
  ],
  [
    "typed text",
    exampleWith(`${action}.4`, (typing) => {
      assert.equal(typing.action, "type");
      typing.option = "secret";
    }),
  ],
  [
    "evidence without a label",
    exampleWith("events.0.callouts.0.body.2", (evidence) => {
      delete evidence.label;
    }),
  ],
  [
    "evidence without a verdict",
    exampleWith("events.0.callouts.0", (callout) => {
      assert.ok(Array.isArray(callout.body));
      callout.body = callout.body.filter(({ purpose }) => purpose !== "assessing");
    }),
  ],
  [
    "a page of a batch without an id",
    exampleWith("events.1.batch.first", (batchPage) => {
      delete batchPage.id;
    }),
  ],
  [
    "a time that does not sort",
    exampleWith("events.2", (event) => {
      event.at = "2026-12-30T12:06:00Z";
    }),
  ],
];

test("the schema refuses what the types refuse, also in a file that somebody else wrote", () => {
  assert.ok(fits(example), JSON.stringify(fits.errors));
  for (const [what, log] of mistakes) {
    assert.equal(fits(log), false, what);
  }
});

test("what a session writes fits the schema", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  const item = comment(1, "Wider");
  await person.keep(item);
  await person.send([item.id]);
  const heard = await agent.listen(AbortSignal.abort());
  assert.ok(heard.type === "batches");
  await agent.acknowledge(heard.batches[0].id);
  await agent.reply([{ comment: item.id, status: "done", text: "Wider" }]);
  await person.keep({ ...item, "sf:status": "withdrawn" });
  await person.send([item.id]);
  const references = [{ name: "Our guide", url: "https://guide.example/keys" }];
  const note = { selectors: savePath, text: "Is this still needed?", references };
  const quote = { type: "TextQuoteSelector", exact: "Save", "sf:isAmbiguous": true } as const;
  const oneOfMany = { selectors: [...savePath, quote], text: "One of many" } satisfies NewCallout;
  const notFound = { text: "Which one?" };
  const [callout] = await agent.showCallouts(page, [claim("Small"), note, oneOfMany, notFound]);
  assert.ok(callout);
  const about = [
    aboutCallout(callout, page),
    answerTo(callout, { page, isThingThere: true }),
    aboutTool('button "Send all"', page),
  ];
  for (const target of about) {
    const another = { ...newComment(target), body: comment(2, "Why?").body };
    await person.keep(another);
    await person.send([another.id]);
  }
  const log: FeedbackLog = {
    format: "feedback-log",
    version: 1,
    events: [...(await agent.read()).events],
  };
  assert.ok(fits(log), JSON.stringify(fits.errors));
  assert.equal(log.events.length, 8);
});

const context = JSON.parse(
  await readFile(new URL("vendor/anno.jsonld", import.meta.url), "utf8"),
) as jsonld.NodeObject;
const fromOurFiles = {
  safe: true,
  documentLoader: async (url: string) => {
    assert.equal(url, "http://www.w3.org/ns/anno.jsonld");
    return { documentUrl: url, document: context };
  },
};
const expand = (document: object): Promise<unknown> =>
  jsonld.expand(document as jsonld.NodeObject, fromOurFiles);

function valuesOf(part: unknown, name: string): unknown[] {
  return typeof part === "object" && part !== null
    ? Object.entries(part).flatMap(([key, value]) =>
        key === name ? [value] : key === "@context" ? [] : valuesOf(value, name),
      )
    : [];
}

const scope = "http://www.w3.org/ns/oa#hasScope";
const value = "http://www.w3.org/1999/02/22-rdf-syntax-ns#value";

test("a reader of Web Annotations who does not know this tool understands every term, without the network", async (t) => {
  const connect = t.mock.method(Socket.prototype, "connect", () => {
    throw new Error("The network is closed.");
  });
  const parts = example.events.flatMap((event) => Object.values(event).flat());
  const documents = parts.filter((part) => typeof part === "object");
  assert.equal(documents.length, 7);
  const expanded = await Promise.all(documents.map(expand));
  for (const term of ["target", "marked", "unmarked"]) {
    const names = valuesOf(documents, `sf:${term}`);
    assert.ok(names.length > 0);
    assert.deepEqual(
      valuesOf(expanded, `${namespace}${term}`),
      names.map((id) => [{ "@id": id }]),
      "a link, not a text",
    );
  }
  const [frames] = valuesOf(expanded, scope);
  assert.deepEqual(
    valuesOf(frames, value),
    [[{ "@value": "iframe:nth-of-type(2)" }], [{ "@value": "#designs" }]],
    "a frame in a frame",
  );
  const own = [...new Set(JSON.stringify(expanded).match(/https:\/\/melodicsoftware[^"]*/g))];
  assert.ok(own.length > 8 && own.every((one) => one.startsWith(namespace)), own.join(" "));
  await assert.rejects(expand({ ...comment(1, "Wider"), unknownTerm: "x" }));
  assert.equal(connect.mock.callCount(), 0);
});
