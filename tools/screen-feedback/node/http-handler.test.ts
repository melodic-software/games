import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Push } from "../core/contracts.ts";
import { comment, id } from "../core/fixtures/conversation.ts";
import type { Asked, Outcome } from "../core/wire.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const limit = { timeout: 20_000 };

async function* pushesOf(response: Response): AsyncGenerator<Push> {
  let text = "";
  for await (const piece of response.body?.pipeThrough(new TextDecoderStream()) ?? []) {
    const lines = `${text}${piece}`.split("\n\n");
    text = lines.pop() ?? "";
    for (const line of lines) {
      yield JSON.parse(line.replace(/^data: /, ""));
    }
  }
}

async function openTab(address: string, tab: string) {
  const session = `${address}screen-feedback/session?tab=${tab}&page=${address}page`;
  const left = new AbortController();
  const pushes = pushesOf(await fetch(session, { signal: left.signal }));
  return {
    leave: () => left.abort(),
    async nextPush<Type extends Push["type"]>(type: Type): Promise<Push & { type: Type }> {
      for (;;) {
        const { value, done } = await pushes.next();
        assert.ok(!done, `The stream ended before ${type}.`);
        if (value.type === type) {
          return value as Push & { type: Type };
        }
      }
    },
    async ask(asked: Asked): Promise<Outcome> {
      const { origin } = new URL(address);
      const headers = { "content-type": "application/json", origin };
      const response = await fetch(session, {
        method: "POST",
        headers,
        body: JSON.stringify(asked),
      });
      return response.json() as Promise<Outcome>;
    },
  };
}

test("a page starts the session, and an agent and the page hear each other", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { address, ask } = await serveWithTool(cleanUp);
  const tab = await openTab(address, "one");
  assert.deepEqual((await tab.nextPush("session-state")).sessionState.facts, []);
  assert.equal((await ask({ word: "comments" })).page, `${address}page`);
  await tab.ask({ type: "keep", item: comment(1, "Wider") });
  assert.deepEqual(await tab.ask({ type: "send", ids: [id(1)] }), { isDone: true });
  const { batches } = await ask({ word: "listen" });
  const [{ id: batch }] = batches as [{ id: string }];
  await ask({ word: "ack", batch });
  await ask({ word: "answer", answers: [{ comment: "c1", status: "done", words: "It is" }] });
  await tab.nextPush("fact");
  await tab.nextPush("fact");
  const { fact } = await tab.nextPush("fact");
  assert.equal(fact.type, "answered");
  tab.leave();
});

test("a refusal arrives with its reason", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { address } = await serveWithTool(cleanUp);
  const tab = await openTab(address, "one");
  await tab.ask({ type: "keep", item: comment(1, " ") });
  assert.deepEqual(await tab.ask({ type: "send", ids: [id(1)] }), {
    isDone: false,
    refused: { reason: "nothing-said", about: id(1) },
  });
  tab.leave();
});

test("a tab outlives a reload, and is closed when nobody hears it", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { address, ask } = await serveWithTool(cleanUp);
  const before = await openTab(address, "one");
  const other = await openTab(address, "two");
  await before.nextPush("session-state");
  await other.nextPush("session-state");
  await before.ask({ type: "writing", writing: { item: comment(1, "Wi") } as never });
  assert.equal((await ask({ word: "comments" })).isEditorOpen, true);
  before.leave();
  while ((await ask({ word: "comments" })).isEditorOpen) {
    await setImmediate();
  }
  const { sessionState } = await (await openTab(address, "one")).nextPush("session-state");
  assert.ok(sessionState.writing);
  assert.equal((await ask({ word: "comments" })).isEditorOpen, true);
});

test("a session that has ended begins again where it was", limit, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { address, ask } = await serveWithTool(cleanUp);
  const tab = await openTab(address, "one");
  await tab.ask({ type: "keep", item: comment(1, "Wider") });
  await ask({ word: "close" });
  await assert.rejects(tab.nextPush("editor"), /ended before/);
  const again = await openTab(address, "one");
  const { unsent } = (await again.nextPush("session-state")).sessionState;
  assert.deepEqual(
    unsent.map((item) => item.id),
    [id(1)],
  );
});
