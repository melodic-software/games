import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import type { Some } from "./annotation.ts";
import {
  type CommentGroup,
  commentList,
  type FilterName,
  neighborsOf,
  type SortingName,
  type Wanted,
} from "./comment-list.ts";
import {
  acknowledged,
  answered,
  at,
  comment,
  id,
  numbered,
  reply,
  sent,
  target,
  withdrawn,
} from "./fixtures/conversation.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { type KnownComment, knownComments } from "./query.ts";
import { withRewording } from "./rewording.ts";

const everything: Wanted = { filter: "all", search: "", sorting: "number" };
const nameOf = ({ id: wanted }: Comment): string => `Thing ${Number(wanted.slice(-12))}`;

const known = (
  numbers: readonly number[],
  facts: readonly Fact[],
  unsent: readonly (Comment | Reply)[] = [],
): KnownComment[] => [
  ...knownComments({
    state: merge(emptyState, facts),
    unsent,
    numberedComments: numbered(...numbers),
  }).values(),
];
const numberOf = ({ comment: { id: own } }: KnownComment): number => Number(own.slice(-12));
const shownIn = (groups: readonly CommentGroup[]): number[] =>
  groups.flatMap(({ comments }) => comments.map(numberOf));
const listed = (all: readonly KnownComment[], wanted: Partial<Wanted>): number[] =>
  shownIn(commentList(all, nameOf, { ...everything, ...wanted }).groups);
const grouped = (all: readonly KnownComment[]) =>
  commentList(all, nameOf, { ...everything, sorting: "agent" }).groups.map((group) => [
    group.name,
    shownIn([group]),
  ]);

const kinds = [
  "never-sent",
  "sent",
  "read",
  "in-progress",
  "question",
  "done",
  "declined",
  "withdrawn",
  "unsent-reply",
] as const;
type Kind = (typeof kinds)[number];
const finishedKinds: readonly Kind[] = ["done", "declined", "withdrawn"];
const openKinds = kinds.filter((kind) => !finishedKinds.includes(kind));

function factsOf(kind: Kind, number: number, minute: number): Fact[] {
  const begin = sent(minute, comment(number, "Wider", kind === "withdrawn" ? withdrawn : {}));
  const about = { comment: number, batch: minute };
  switch (kind) {
    case "never-sent":
      return [];
    case "sent":
    case "withdrawn":
    case "unsent-reply":
      return [begin];
    case "read":
      return [begin, acknowledged(minute)];
    default:
      return [begin, acknowledged(minute), answered(minute + 30, about, kind)];
  }
}
function unsentOf(kind: Kind, number: number): (Comment | Reply)[] {
  if (kind === "never-sent") {
    return [comment(number, "Wider")];
  }
  return kind === "unsent-reply" ? [reply(number + 100, number)] : [];
}
function conversationsOf(all: readonly Kind[], minutes: readonly number[] = []): KnownComment[] {
  const each = all.map((kind, index) => ({
    kind,
    number: index + 1,
    minute: minutes[index] ?? index + 10,
  }));
  return known(
    each.map(({ number }) => number),
    each.flatMap(({ kind, number, minute }) => factsOf(kind, number, minute)),
    each.flatMap(({ kind, number }) => unsentOf(kind, number)),
  );
}
const conversations = fc
  .record({
    all: fc.array(fc.constantFrom(...kinds), { maxLength: 12 }),
    minutes: fc.shuffledSubarray(
      Array.from({ length: 12 }, (_, index) => index + 10),
      { minLength: 12 },
    ),
  })
  .map(({ all, minutes }) => ({ all, comments: conversationsOf(all, minutes) }));
const sorting = fc.constantFrom<SortingName[]>("number", "newest", "agent");
const always = { seed: 11, numRuns: 1000 };

const ascending = (numbers: readonly number[]): number[] =>
  numbers.toSorted((one, other) => one - other);
const placesOf = (all: readonly Kind[], wanted: readonly Kind[]): number[] =>
  all.flatMap((kind, index) => (wanted.includes(kind) ? [index + 1] : []));

test("filter, sorting and groups lose no comment and show none twice", async () => {
  const kindsIn: Readonly<Record<FilterName, readonly Kind[]>> = {
    question: ["question"],
    open: openKinds,
    done: finishedKinds,
    all: kinds,
  };
  const filter = fc.constantFrom<FilterName[]>("question", "open", "done", "all");
  await fc.assert(
    fc.property(conversations, filter, sorting, ({ all, comments }, wanted, order) => {
      const shown = listed(comments, { filter: wanted, sorting: order });
      assert.deepEqual(ascending(shown), placesOf(all, kindsIn[wanted]));
    }),
    always,
  );
});

test("counts are over all comments, whatever is searched, filtered or sorted", async () => {
  await fc.assert(
    fc.property(conversations, sorting, ({ all, comments }, order) => {
      const wanted = { filter: "question", search: "nowhere", sorting: order } as const;
      const { counts, groups } = commentList(comments, nameOf, wanted);
      assert.deepEqual(shownIn(groups), []);
      assert.deepEqual(counts, {
        question: placesOf(all, ["question"]).length,
        open: placesOf(all, openKinds).length,
        done: placesOf(all, finishedKinds).length,
        all: all.length,
      });
    }),
    always,
  );
});

test("a search finds names, everybody's words, unsent words and names of files", () => {
  const file = { type: "Image", id: id(90), format: "image/png", "sf:name": "Plan.PNG" } as const;
  const quoted = comment(5, "", {
    target: [{ ...target(50), selector: [{ type: "TextQuoteSelector", exact: "Save parcel" }] }],
  });
  const all = known(
    [1, 2, 3, 4, 5],
    [
      sent(10, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue")),
      acknowledged(10),
      answered(11, { comment: 1, batch: 10 }, "question", "How wide?"),
      sent(12, reply(20, 2, { body: [file] })),
    ],
    [
      reply(21, 3),
      comment(4, "Straße"),
      withRewording(quoted, { target: id(50), to: "Keep parcel" }),
    ],
  );
  const found = (search: string): number[] => listed(all, { search });
  assert.deepEqual(found("  WIDE? "), [1]);
  assert.deepEqual(found("plan.png"), [2]);
  assert.deepEqual(found("which one"), [3]);
  assert.deepEqual(found("STRASSE"), [4]);
  assert.deepEqual(found("keep PARCEL"), [5]);
  assert.deepEqual(found("thing 3"), [3]);
  assert.deepEqual(found(" "), [1, 2, 3, 4, 5]);
  assert.deepEqual(found("nowhere"), []);
});

test("without groups there is one group without a name, also when nothing is found", () => {
  const all = conversationsOf(["sent", "read"]);
  const groupsFor = (wanted: Partial<Wanted>) =>
    commentList(all, nameOf, { ...everything, ...wanted }).groups;
  assert.deepEqual(groupsFor({}), [{ comments: all }]);
  assert.deepEqual(groupsFor({ search: "nowhere", sorting: "newest" }), [{ comments: [] }]);
  assert.deepEqual(groupsFor({ search: "nowhere", sorting: "agent" }), []);
});

test("the smallest number comes first, whatever the order of the comments", () => {
  const all = conversationsOf(["sent", "never-sent", "done"]);
  assert.deepEqual(listed(all.toReversed(), {}), [1, 2, 3]);
});

test("the newest is by the latest message of anybody, sent or not", () => {
  const all = known(
    [1, 2, 3, 4, 5],
    [
      sent(10, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue")),
      acknowledged(10),
      sent(20, reply(20, 1)),
      answered(30, { comment: 2, batch: 10 }, "done"),
      sent(25, comment(4, "Written early, sent late")),
      sent(21, reply(22, 2)),
    ],
    [reply(21, 3, { modified: at(40) }), comment(5, "Early", { created: at(5) })],
  );
  assert.deepEqual(listed(all, { sorting: "newest" }), [3, 2, 4, 1, 5]);
});

test("for the agent, groups come in the order of its work, without empty ones", () => {
  const all = conversationsOf([...kinds].toReversed());
  assert.deepEqual(grouped(all), [
    ["now", [6]],
    ["next", [7]],
    ["waiting", [8]],
    ["question", [5]],
    ["not-sent", [1, 9]],
    ["finished", [2, 3, 4]],
  ]);
  assert.deepEqual(grouped(conversationsOf(["declined", "sent"])), [
    ["waiting", [2]],
    ["finished", [1]],
  ]);
});

test("in a group comes first what the person sent something for the longest ago", () => {
  const items: Some<Comment | Reply> = [comment(1, "Wider"), comment(2, "Slow")];
  const all = known(
    [4, 1, 2, 3],
    [
      sent(10, ...items),
      sent(20, comment(3, "Blue")),
      sent(30, reply(20, 1)),
      acknowledged(10),
      acknowledged(20),
      acknowledged(30),
      answered(40, { comment: 2, batch: 10 }, "done"),
      answered(35, { comment: 3, batch: 20 }, "done"),
      answered(31, { comment: 1, batch: 30 }, "done"),
    ],
    [comment(4, "New")],
  );
  assert.deepEqual(grouped(all), [
    ["not-sent", [4]],
    ["finished", [2, 3, 1]],
  ]);
  const withReply = known(
    [2, 1],
    [sent(10, comment(1, "Wider"))],
    [comment(2, "New"), reply(20, 1)],
  );
  assert.deepEqual(grouped(withReply), [["not-sent", [1, 2]]]);
});

const besides = (all: readonly KnownComment[], opened: number, wanted: Partial<Wanted> = {}) => {
  const { groups } = commentList(all, nameOf, { ...everything, ...wanted });
  const { next, previous } = neighborsOf(groups, id(opened));
  return [previous, next].map((one) => one && numberOf(one));
};

test("next and previous follow the screen, around the end, past what was never sent", () => {
  const all = conversationsOf(["sent", "never-sent", "in-progress", "unsent-reply"]);
  assert.deepEqual(besides(all, 1), [4, 3]);
  assert.deepEqual(besides(all, 3), [1, 4]);
  assert.deepEqual(besides(all, 4), [3, 1]);
  assert.deepEqual(besides(all, 2), [1, 3]);
  assert.deepEqual(besides(all, 1, { sorting: "agent" }), [3, 4]);
});

test("an opened comment that is filtered out counts as the last one", () => {
  const all = conversationsOf(["sent", "done", "read", "sent"]);
  assert.deepEqual(besides(all, 2, { filter: "open" }), [4, 1]);
});

test("with nothing to go to there is no next and no previous", () => {
  const all = conversationsOf(["sent", "never-sent"]);
  assert.deepEqual(besides(all, 1), [undefined, undefined]);
  assert.deepEqual(besides(all, 1, { search: "nowhere" }), [undefined, undefined]);
  assert.deepEqual(besides(all, 2), [1, 1]);
});
