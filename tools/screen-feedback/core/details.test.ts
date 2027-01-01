import assert from "node:assert/strict";
import test from "node:test";

import { hasMark, withMark, withMarkChanged, withoutMarks } from "./compose.ts";
import {
  type Details,
  detailsOf,
  withDetail,
  withDetailsBefore,
  withoutDetail,
  withSameLeftOut,
} from "./details.ts";
import { at, snapshot, target } from "./fixtures/conversation.ts";
import type { Comment } from "./generated/feedback-log.ts";

const browser = { name: "Browser 1" } as Details["browser"] & object;
const pressed = (minute: number) => ({ at: at(minute), action: "key", key: "Enter" }) as const;
const joining = { isJoining: true };
const [first, second] = [pressed(1), pressed(2)];
const marked = withMark(
  undefined,
  { target: { ...target(31), state: snapshot(40, { breadcrumbs: [first], browser }) } },
  joining,
);
const changedTo = (comment: Comment, details: Details): Comment => {
  const changed = { ...target(31), state: snapshot(41, details) };
  return withMarkChanged(comment, withDetailsBefore(changed, comment));
};

test("a mark that is changed keeps what went before it, and adds what is new", () => {
  const changed = changedTo(marked, { breadcrumbs: [second] });
  assert.deepEqual(detailsOf(changed), { breadcrumbs: [first, second], browser });
});

test("a mark that is changed does not repeat what another mark still holds", () => {
  const both = withMark(
    marked,
    { target: { ...target(32), state: snapshot(40, { breadcrumbs: [first] }) } },
    joining,
  );
  assert.deepEqual(detailsOf(changedTo(both, { breadcrumbs: [second] })).breadcrumbs, [
    second,
    first,
  ]);
});

test("a detail that is left out stays out of a changed mark, and can be put back", () => {
  const { item, leftOut } = withoutDetail(marked, "breadcrumbs");
  const changed = changedTo(item, {});
  assert.deepEqual(detailsOf(changed), { browser });
  assert.deepEqual(detailsOf(withDetail(changed, leftOut)), { breadcrumbs: [first], browser });
});

test("undo does not bring back a detail that was left out after the step", () => {
  const second31 = { target: { ...target(32), state: snapshot(41, { breadcrumbs: [second] }) } };
  const now = withoutDetail(withMark(marked, second31, joining), "breadcrumbs").item;
  assert.deepEqual(detailsOf(withSameLeftOut(marked, now)), { browser });
  const cleared = withoutMarks(marked);
  assert.equal(hasMark(cleared), false);
  assert.deepEqual(withSameLeftOut(marked, cleared), marked);
});

test("what only one of several snapshots holds is among the details of the comment", () => {
  const error = { at: at(1), message: "Failed" };
  const failed = { at: at(2), method: "GET", url: "https://example.org/bays", status: 500 };
  const details = { pageErrors: [error], failedRequests: [failed] } as unknown as Details;
  for (const [former, latter] of [
    [details, {}],
    [{}, details],
  ] as const) {
    const first31 = { target: { ...target(31), state: snapshot(40, former) } };
    const second32 = { target: { ...target(32), state: snapshot(41, latter) } };
    const both = withMark(withMark(undefined, first31, joining), second32, joining);
    assert.deepEqual(detailsOf(both), details);
  }
});
