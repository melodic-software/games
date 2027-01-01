import assert from "node:assert/strict";
import { test } from "node:test";

import { type Changes, changedRequest, type examples } from "../core/fixtures/changed-request.ts";
import { stageAt } from "./fixtures/callouts.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { readRequest } from "./slices/request/read-request.ts";

const requestWith = (name: keyof typeof examples, changes: Changes) =>
  readRequest(JSON.stringify(changedRequest(name, changes)));

test("the agent learns which steps point at nothing on the page", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { ask } = await stageAt(cleanUp, "/bays");
  const lost = await ask({ word: "request", request: requestWith("approve", {}) });
  assert.deepEqual(lost.notFound, [{ step: "look", target: { selector: "#start" } }]);
  assert.match(lost.note, /send the request again/);

  const pointed = requestWith("approve", {
    "steps[0].target.selector": "#row-1",
    id: "start-screen-3",
  });
  const found = await ask({ word: "request", request: pointed });
  assert.deepEqual([found.request, found.notFound], ["start-screen-3", undefined]);

  const { requests } = await ask({ word: "comments" });
  assert.deepEqual(
    requests.map(({ id, isReplaced = false }: { id: string; isReplaced?: boolean }) => [
      id,
      isReplaced,
    ]),
    [
      ["start-screen-2", true],
      ["start-screen-3", false],
    ],
  );
  const { request } = await ask({ word: "comments", comment: "start-screen-3" });
  assert.deepEqual([request.title, request.messages], ["The new start screen", []]);
});

test("what stands on a page to come is not looked for on this one", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { ask, site } = await stageAt(cleanUp, "/bays");
  const later = { "steps[1].page": "/next", "steps[2].target": { selector: "#later" } };
  const { notFound } = await ask({ word: "request", request: requestWith("guide", later) });
  assert.equal(notFound, undefined);
  const request = requestWith("approve", {});
  const closed = await ask({ word: "request", request, page: `${site}/next` });
  assert.equal(closed.notFound, undefined);
  assert.match(closed.note, /not open now/);
});
