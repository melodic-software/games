import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Socket } from "node:net";
import test from "node:test";

import { Ajv2020 } from "ajv/dist/2020.js";
import jsonld from "jsonld";

import example from "../schemas/examples/feedback-log.example.json" with { type: "json" };
import logOfRequest from "../schemas/examples/feedback-log.request.example.json" with {
  type: "json",
};
import responseExample from "../schemas/examples/feedback-response.example.json" with {
  type: "json",
};
import schema from "../schemas/feedback-log.schema.json" with { type: "json" };
import requestSchema from "../schemas/feedback-request.schema.json" with { type: "json" };
import responseSchema from "../schemas/feedback-response.schema.json" with { type: "json" };
import { namespace, newComment, newReply, newResponse } from "./annotation.ts";
import type { NewCallout } from "./callout.ts";
import { cards, claim, comment, page, reply, savePath } from "./fixtures/conversation.ts";
import { openWithOneTab } from "./fixtures/window.ts";
import type { FeedbackLog } from "./generated/feedback-log.ts";
import { memoryStorage } from "./memory-storage.ts";
import { aboutCallout, aboutTool, answerTo } from "./own-targets.ts";

const ajv = new Ajv2020({
  allowUnionTypes: true,
  schemas: {
    "feedback-log.schema.json": schema,
    "feedback-request.schema.json": requestSchema,
    "feedback-response.schema.json": responseSchema,
  },
});
const fits = ajv.getSchema("feedback-log.schema.json") ?? assert.fail("There is no schema.");

type Change = (part: Record<string, unknown>) => void;
const exampleWith = (path: string, change: Change): unknown => copyWith(example, path, change);
const requestWith = (path: string, change: Change): unknown => copyWith(logOfRequest, path, change);
function copyWith(log: object, path: string, change: Change): unknown {
  const copy = structuredClone(log);
  const part = path.split(".").reduce<unknown>((one, name) => Object(one)[name], copy);
  assert.ok(part, `The example has nothing at ${path}.`);
  change(part as Record<string, unknown>);
  return copy;
}

const first = "events.1.batch.first.items.0";
const breadcrumb = `${first}.target.0.state.sf:snapshot.breadcrumbs`;
const response = "events.4.batch.first.items.1.sf:response";
const mistakes: [string, unknown][] = [
  [
    "a request that breaks its own format",
    requestWith("events.0.request.sf:request", (request) => {
      delete request.title;
    }),
  ],
  [
    "a request of a person",
    requestWith("events.0.request", (request) => {
      request.creator = { type: "Person" };
    }),
  ],
  ...["", " ", " Planner", "Plan\nner", "x".repeat(41)].map((name): [string, unknown] => [
    `an agent that is called ${JSON.stringify(name)}`,
    requestWith("events.0.request.creator", (agent) => {
      agent.name = name;
    }),
  ]),
  [
    "a request about two pages",
    requestWith("events.0.request", (request) => {
      assert.ok(Array.isArray(request.target));
      request.target = [...request.target, ...request.target];
    }),
  ],
  [
    "a request with the context of a comment",
    requestWith("events.0.request", (request) => {
      request["@context"] = comment(1, "Wider")["@context"];
    }),
  ],
  [
    "a response that does not say whether the person is through",
    requestWith(response, (said) => {
      delete said.isFinished;
    }),
  ],
  [
    "a response that is a reply too",
    requestWith("events.4.batch.first.items.1", (item) => {
      item.body = [{ type: "TextualBody", purpose: "replying", value: "Cards" }];
    }),
  ],
  ...(
    [
      ["an answer that says nothing", { question: "layout" }],
      ["an answer in empty words", { question: "layout", text: " " }],
      ["an answer without a choice", { question: "layout", answer: [] }],
      ["an answer that is skipped too", { question: "layout", answer: "cards", isSkipped: true }],
      ["an answer that is not skipped", { question: "layout", isSkipped: false }],
      ["an answer to nothing", { answer: "cards" }],
      ["a comment that is named by its key", { question: "layout", comments: ["c4"] }],
      ["a value that was not changed", { tuned: [] }],
      ["a change that does not say from where", { tuned: [{ value: "gap", to: 18 }] }],
      ["a skipped value with a change", { value: "gap", isSkipped: true, to: 18 }],
    ] as const
  ).map(([what, answer]): [string, unknown] => [
    what,
    requestWith(response, (said) => {
      said.answers = [answer];
    }),
  ]),
  [
    "a place where something should move to, which the tool never writes",
    exampleWith(`${first}.body.6`, (origin) => {
      assert.equal(origin.purpose, "linking");
      origin.purpose = "editing";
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
    exampleWith(`${breadcrumb}.4`, (typing) => {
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
    "evidence without a finding",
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
  assert.ok(fits(logOfRequest), JSON.stringify(fits.errors));
  const named = requestWith("events.0.request.creator", (agent) => {
    agent.name = "P 2";
  });
  assert.ok(fits(named), JSON.stringify(fits.errors));
  const other = requestWith(response, (said) => Object.assign(said, responseExample));
  assert.ok(fits(other), JSON.stringify(fits.errors));
  for (const [what, log] of mistakes) {
    assert.equal(fits(log), false, what);
  }
});

test("what a session writes fits the schema", async () => {
  const { person, agentNamed } = await openWithOneTab(memoryStorage());
  const agent = agentNamed("Planner");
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
  const { id: asked } = await agent.request(page, cards);
  const answers = [
    { question: "layout", answer: ["cards", "board"], comments: [item.id] },
    { question: "size", answer: 12, text: "About" },
    { question: "why", isSkipped: true, comments: [item.id] },
    { tuned: [{ value: "gap", from: 12, to: 18 }] },
    { value: "layout", isSkipped: true },
  ] satisfies Parameters<typeof newResponse>[1]["answers"];
  const said = newResponse(asked, { isFinished: true, answers });
  const question = { ...newReply(asked), body: reply(1, 1).body, "sf:step": "layout" };
  for (const one of [question, said, { ...said, "sf:status": "withdrawn" as const }]) {
    await person.keep(one);
    await person.send([one.id]);
  }
  const log: FeedbackLog = {
    format: "feedback-log",
    version: 1,
    events: [...(await agent.read()).events],
  };
  assert.ok(fits(log), JSON.stringify(fits.errors));
  assert.equal(log.events.length, 12);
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
  const events = [...example.events, ...logOfRequest.events];
  const parts = events.flatMap((event) => Object.values(event).flat());
  const documents = parts.filter((part) => typeof part === "object");
  assert.equal(documents.length, 14);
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
  for (const term of ["request", "response"]) {
    const whole = valuesOf(documents, `sf:${term}`);
    assert.ok(whole.length > 0);
    assert.deepEqual(
      valuesOf(expanded, `${namespace}${term}`),
      whole.map((one) => [{ "@type": "@json", "@value": one }]),
      "data as it was written",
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
