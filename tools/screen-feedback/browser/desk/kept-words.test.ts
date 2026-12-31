import assert from "node:assert/strict";
import { test } from "node:test";

import type { Mark } from "../../core/compose.ts";
import { comment, id, page, target } from "../../core/fixtures/conversation.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { type Point, svgOf } from "../../core/shapes.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";

function draftsOver(
  keep: DocumentSession["keep"],
  {
    sent = comment(1, "Wider"),
    kept = (_id: string): Comment | Reply | undefined => comment(1, "Narrower"),
  } = {},
) {
  const dropped: string[] = [];
  const session: Partial<DocumentSession> = {
    keep,
    drop: async (one) => void dropped.push(one),
    setWriting: () => undefined,
  };
  const drafts = openDrafts({
    session: session as DocumentSession,
    kept,
    sent: ({ id: one }) => (one === sent.id ? sent : undefined),
    isLost: () => false,
    explain: String,
    changed: () => undefined,
  });
  return { drafts, dropped };
}

test("a page may be loaded again when all words are kept, and not before", async () => {
  const onTheWay = Promise.withResolvers<void>();
  const { drafts } = draftsOver(() => onTheWay.promise);
  drafts.begin({ item: comment(2, "Slow") });
  let areKept: boolean | undefined;
  const asked = drafts.areKept().then((answer) => {
    areKept = answer;
  });
  await new Promise(setImmediate);
  assert.equal(areKept, undefined);
  onTheWay.resolve();
  await asked;
  assert.equal(areKept, true);

  const { drafts: failing } = draftsOver(() => Promise.reject(new Error("The disk is full.")));
  failing.begin({ item: comment(2, "Slow") });
  assert.equal(await failing.areKept(), false);
});

test("words that are again as they were sent are no change", async () => {
  const kept: string[] = [];
  const { drafts, dropped } = draftsOver(async (item) => void kept.push(wordsOf(item)));
  drafts.begin({ item: comment(1, "Wider") });
  assert.deepEqual(kept, []);
  drafts.write("Narrower");
  drafts.write("Wider");
  await drafts.close();
  assert.deepEqual(dropped, [id(1)]);
});

test("words that cannot be kept hold up no others, and come back to their field", async () => {
  const kept: string[] = [];
  const { drafts } = draftsOver(async (item) => {
    if (item.id === id(2)) {
      throw new Error("The disk is full.");
    }
    kept.push(wordsOf(item));
  });
  drafts.begin({ item: comment(2, "Slow") });
  drafts.begin({ item: comment(3, "Blue") });
  assert.equal(drafts.trouble(), "", "the field with the other words has no trouble");
  await drafts.close();
  assert.ok(kept.includes("Blue"));
  assert.equal(drafts.now()?.item.id, id(2));
  assert.notEqual(drafts.trouble(), "");
});

test("words that another window deleted are kept again when the person leaves the field", async () => {
  const kept: string[] = [];
  const keep = async (item: Parameters<DocumentSession["keep"]>[0]): Promise<void> =>
    void kept.push(wordsOf(item));
  const { drafts } = draftsOver(keep, { kept: () => undefined });
  drafts.begin({ item: comment(2, "Slow") });
  await drafts.areKept();
  kept.length = 0;
  assert.equal(await drafts.close(), true);
  assert.deepEqual(kept, ["Slow"]);
});

const thing = target(31);
const drawnOn = (...points: [Point, ...Point[]]): Mark => {
  const value = svgOf({ points, isClosed: false, size: { width: 90, height: 90 } });
  const refinedBy = { type: "SvgSelector", value } as const;
  return { target: { ...thing, selector: [{ type: "CssSelector", value: "#bays", refinedBy }] } };
};
const drawing = drawnOn({ x: 0, y: 0 }, { x: 50, y: 40 });
const arrow: Mark = {
  target: thing,
  about: { type: "SpecificResource", purpose: "linking", source: page, "sf:at": thing.id },
};

function draftsWith(mark: Mark) {
  const store = new Map<string, Comment | Reply>();
  const { drafts, dropped } = draftsOver(async (item) => void store.set(item.id, item), {
    kept: (one) => store.get(one),
  });
  const box = { x: 0, y: 0, width: 9, height: 9 };
  drafts.mark({ mark, gesture: { isJoining: false }, box });
  return { drafts, dropped, store };
}

for (const [name, mark, isKept] of [
  ["a drawing", drawing, true],
  ["an arrow", arrow, true],
  ["a click on a thing", { target: thing }, false],
  ["a click in a picture", drawnOn({ x: 5, y: 5 }), false],
] as const) {
  test(`${name} without words is ${isKept ? "kept" : "gone"} when its field is left`, async () => {
    const { drafts, store } = draftsWith(mark);
    assert.equal(await drafts.close(), true);
    assert.equal(store.size, isKept ? 1 : 0);
  });
}

test("a click without words is kept when the person adds it, and stays when it is only looked at", async () => {
  const { drafts, store } = draftsWith({ target: thing });
  assert.equal(await drafts.add(), true);
  const [added] = store.values();
  assert.ok(added);
  drafts.begin({ item: added });
  await drafts.close();
  assert.deepEqual([...store.values()], [added]);

  drafts.begin({ item: added });
  drafts.undoMark();
  await new Promise(setImmediate);
  assert.equal(drafts.now(), undefined);
});

test("a drawing without words is gone when the person takes it back", async () => {
  const { drafts, dropped, store } = draftsWith(drawing);
  await drafts.areKept();
  drafts.undoMark();
  await drafts.close();
  await new Promise(setImmediate);
  assert.equal(drafts.now(), undefined);
  assert.deepEqual(dropped, [...store.keys()]);
});
