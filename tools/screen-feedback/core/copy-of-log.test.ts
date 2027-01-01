import assert from "node:assert/strict";
import { test } from "node:test";

import { withDrafts } from "./copy-of-log.ts";
import { at, comment, id, reply, sent } from "./fixtures/conversation.ts";
import { limits } from "./limits.ts";
import { emptyState, merge } from "./log.ts";

test("a copy also has the drafts, and says what cannot go into it", () => {
  const events = [sent(1, comment(1, "Wider"))];
  const long = comment(3, "x".repeat(limits.letters + 1));
  const items = [comment(2, "Higher"), long, comment(4, ""), reply(5, 1)];
  const all = withDrafts(events, { items, state: merge(emptyState, events), at: at(9) });
  const [before, batch, ...others] = all.events;
  assert.deepEqual([before, others], [events[0], []]);
  assert.ok(batch?.type === "sent");
  assert.deepEqual(
    batch.batch.first.items.map((item) => item.id),
    [id(2), id(5)],
  );
  assert.deepEqual([...all.whyNot], [[id(3), "too-long"]]);
  assert.equal(events.length, 1);
});

test("without a draft a copy is the history itself", () => {
  const events = [sent(1, comment(1, "Wider"))];
  const all = withDrafts(events, { items: [], state: merge(emptyState, events), at: at(9) });
  assert.deepEqual(all.events, events);
});
