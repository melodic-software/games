import assert from "node:assert/strict";
import { on, once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { request as send } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { WebSocket } from "ws";

import type { Push } from "../core/contracts.ts";
import { changedRequest } from "../core/fixtures/changed-request.ts";
import { comment, id } from "../core/fixtures/conversation.ts";
import type { Asked, Outcome, ToDocument } from "../core/wire.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const limit = { timeout: 20_000 };

const toldBy = (socket: WebSocket): AsyncGenerator<ToDocument> =>
  readAll(on(socket, "message", { close: ["close"] }));
async function* readAll(messages: AsyncIterable<unknown[]>): AsyncGenerator<ToDocument> {
  for await (const [text] of messages) {
    yield JSON.parse(String(text));
  }
}

async function openTab(url: string, tab: string, more = "") {
  const session = `${url}screen-feedback/session?tab=${tab}&page=${url}page${more}`;
  const socket = new WebSocket(session, { origin: new URL(url).origin });
  const all = toldBy(socket);
  await once(socket, "open");
  let requests = 0;
  return {
    socket,
    leave: () => socket.terminate(),
    async nextPush<Type extends Push["type"]>(type: Type): Promise<Push & { type: Type }> {
      for (;;) {
        const { value, done } = await all.next();
        assert.ok(!done, `The stream ended before ${type}.`);
        if (value.type === "push" && value.push.type === type) {
          return value.push as Push & { type: Type };
        }
      }
    },
    async ask(asked: Asked): Promise<Outcome> {
      requests += 1;
      const request = String(requests);
      const answers = toldBy(socket);
      socket.send(JSON.stringify({ ...asked, request }));
      for await (const told of answers) {
        if (told.type === "outcome" && told.request === request) {
          return told.outcome;
        }
      }
      return assert.fail("The stream ended before the answer.");
    },
  };
}

test("a page starts the session, and an agent and the page hear each other", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const tab = await openTab(url, "one");
  assert.deepEqual((await tab.nextPush("session-state")).sessionState.events, []);
  assert.equal((await ask({ word: "comments" })).page, `${url}page`);
  await tab.ask({ type: "keep", edit: { item: comment(1, "Wider") } });
  assert.deepEqual(await tab.ask({ type: "send", ids: [id(1)] }), { isDone: true });
  const { batches } = await ask({ word: "listen" });
  const [{ id: batch }] = batches as [{ id: string }];
  await ask({ word: "ack", batch });
  await ask({ word: "reply", replies: [{ comment: "c1", status: "done", text: "It is" }] });
  await tab.nextPush("event");
  await tab.nextPush("event");
  const { event } = await tab.nextPush("event");
  assert.equal(event.type, "replied");
  tab.leave();
});

test("a refusal arrives with its reason", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url } = await serveWithTool(cleanUp);
  const tab = await openTab(url, "one");
  await tab.ask({ type: "keep", edit: { item: comment(1, " ") } });
  assert.deepEqual(await tab.ask({ type: "send", ids: [id(1)] }), {
    isDone: false,
    refused: { reason: "nothing-said", about: id(1) },
  });
  tab.leave();
});

test("what a page asked for is answered after all that it changed", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url } = await serveWithTool(cleanUp);
  const tab = await openTab(url, "one");
  await tab.nextPush("session-state");
  const told = toldBy(tab.socket);
  await tab.ask({ type: "keep", edit: { item: comment(1, "Wider") } });
  const all = [await told.next(), await told.next(), await told.next()].map(({ value }) =>
    value.type === "push" ? value.push.type : value.type,
  );
  assert.deepEqual(all, ["numbered", "kept", "outcome"]);
  tab.leave();
});

test(
  "a page that breaks off in the middle of a message ends nothing for the others",
  limit,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url } = await serveWithTool(cleanUp);
    const tab = await openTab(url, "one");
    await tab.nextPush("session-state");
    const headers = {
      connection: "upgrade",
      upgrade: "websocket",
      "sec-websocket-version": "13",
      "sec-websocket-key": "AAAAAAAAAAAAAAAAAAAAAA==",
      origin: new URL(url).origin,
    };
    const opening = send(`${url}screen-feedback/session?tab=two`, { headers }).end();
    const [, other] = await once(opening, "upgrade");
    const beginOfLongText = [0x81, 0xfe, 0xff, 0xff, 0, 0, 0, 0, 0x7b];
    other.write(Buffer.from(beginOfLongText));
    other.destroySoon();
    tab.socket.send("{");
    assert.deepEqual(await tab.ask({ type: "check" }), { isDone: true });
    tab.leave();
  },
);

test("a tab outlives a reload, and is closed when nobody hears it", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const before = await openTab(url, "one");
  const other = await openTab(url, "two");
  await before.nextPush("session-state");
  await other.nextPush("session-state");
  await before.ask({ type: "writing", writing: { item: comment(1, "Wi") } });
  assert.equal((await ask({ word: "comments" })).isEditorOpen, true);
  before.leave();
  while ((await ask({ word: "comments" })).isEditorOpen) {
    await setImmediate();
  }
  const { sessionState } = await (await openTab(url, "one")).nextPush("session-state");
  assert.ok(sessionState.writing);
  assert.equal((await ask({ word: "comments" })).isEditorOpen, true);
});

test(
  "callouts reach the page of a dev server, and nobody claims to have looked there",
  limit,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const tab = await openTab(url, "one");
    await tab.nextPush("session-state");
    const callouts = [{ selector: "#save", text: "Make it larger." }];
    for (const page of [undefined, `${url}page`]) {
      const answer = await ask({ word: "callouts", callouts, ...(page && { page }) });
      assert.deepEqual([answer.page, answer.notFound], [`${url}page`, undefined]);
      assert.match(String(answer.note), /did not start, so nobody has looked/);
      const { event } = await tab.nextPush("event");
      assert.equal(event.type, "callouts-replaced");
    }
    tab.leave();
  },
);

test(
  "a request reaches the page of a dev server, and nobody claims to have looked there",
  limit,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const tab = await openTab(url, "one");
    await tab.nextPush("session-state");
    const request = changedRequest("guide", {
      "steps.0.page": undefined,
      "steps.0.target": { selector: "#save" },
    });
    for (const page of [undefined, `${url}page`]) {
      const answer = await ask({ word: "request", request, ...(page && { page }) });
      assert.deepEqual([answer.page, answer.notFound], [`${url}page`, undefined]);
      assert.match(
        String(answer.note),
        /^The person sees the request beside .* so nobody has looked/,
      );
      const { event } = await tab.nextPush("event");
      assert.equal(event.type, "requested");
    }
    tab.leave();
  },
);

test("a page is outdated until its tab loads the next one", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const isOutdated = async (more?: string): Promise<boolean> => {
    const tab = await openTab(url, "one", more);
    const { sessionState } = await tab.nextPush("session-state");
    tab.leave();
    return sessionState.isOutdated;
  };
  const other = await openTab(url, "two");
  await isOutdated("&loaded");
  await ask({ word: "reload" });
  assert.deepEqual([await isOutdated(), await isOutdated("&loaded")], [true, false]);
  other.leave();
});

test("work that was begun is what comes next, also when nothing new is said", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask, tell } = await serveWithTool(cleanUp);
  const tab = await openTab(url, "one");
  assert.deepEqual((await tell({ word: "listen", seconds: 0.05 })).next, ["listen"]);
  await tab.ask({ type: "keep", edit: { item: comment(1, "Wider") } });
  await tab.ask({ type: "send", ids: [id(1)] });
  const { batches } = await ask({ word: "listen" });
  const [{ id: batch }] = batches as [{ id: string }];
  await ask({ word: "ack", batch });
  await ask({ word: "reply", replies: [{ comment: "c1", status: "in-progress", text: "" }] });
  const { answer, next } = await tell({ word: "listen", seconds: 0.05 });
  const [{ comment: begun }] = answer.unfinished as [{ comment: string }];
  assert.deepEqual([answer.waiting, begun], [true, "c1"]);
  assert.deepEqual(next, ["reply", "c1", "done"]);
  const folder = mkdtempSync(join(tmpdir(), "log-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  await tell({ word: "export", output: folder });
  assert.deepEqual((await tell({ word: "import", from: folder })).next, next);
  tab.leave();
});

test("a session that has ended begins again where it was", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { url, ask } = await serveWithTool(cleanUp);
  const tab = await openTab(url, "one");
  await tab.ask({ type: "keep", edit: { item: comment(1, "Wider") } });
  await ask({ word: "close" });
  await assert.rejects(tab.nextPush("editor"), /ended before/);
  const again = await openTab(url, "one");
  const { unsent } = (await again.nextPush("session-state")).sessionState;
  assert.deepEqual(
    unsent.map((item) => item.id),
    [id(1)],
  );
});
