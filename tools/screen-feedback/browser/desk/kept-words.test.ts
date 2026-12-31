import assert from "node:assert/strict";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import * as fc from "fast-check";

import type { Mark } from "../../core/compose.ts";
import { contentOf } from "../../core/edit.ts";
import { comment, id, page, target } from "../../core/fixtures/conversation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";
import type { Comment, Reply, Target } from "../../core/generated/feedback-log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import { type Point, svgOf } from "../../core/shapes.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";
import { noPictures } from "./fixtures/pictures.ts";

function draftsOver(
  keep: DocumentSession["keep"],
  {
    sent = comment(1, "Wider"),
    kept = (_id: string): Comment | Reply | undefined => undefined,
    isSent = ({ id: one }: Comment | Reply): Comment | undefined =>
      one === sent.id ? sent : undefined,
    forget = (_id: string): unknown => undefined,
  } = {},
) {
  const dropped: string[] = [];
  const session: Partial<DocumentSession> = {
    keep,
    async drop({ item }) {
      dropped.push(item.id);
      forget(item.id);
    },
    setWriting: () => undefined,
    setUnsaved: () => undefined,
  };
  const drafts = openDrafts({
    session: session as DocumentSession,
    pictures: noPictures,
    kept,
    sent: isSent,
    isDisconnected: () => false,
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

test("whoever only looks at what was sent changes nothing", async () => {
  const kept: string[] = [];
  const { drafts, dropped } = draftsOver(async ({ item }) => void kept.push(wordsOf(item)));
  drafts.begin({ item: comment(1, "Wider") });
  await drafts.close();
  assert.deepEqual([kept, dropped], [[], []]);
});

test("words that cannot be kept hold up no others, and come back to their field", async () => {
  const kept: string[] = [];
  const { drafts } = draftsOver(async ({ item }) => {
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

const thing = target(31);
const drawnOn = (...points: [Point, ...Point[]]): Mark => {
  const value = svgOf({
    kind: points.length === 1 ? "point" : "drawing",
    points,
    size: { width: 90, height: 90 },
  });
  const refinedBy = { type: "SvgSelector", value } as const;
  return { target: { ...thing, selector: [{ type: "CssSelector", value: "#bays", refinedBy }] } };
};
const drawing = drawnOn({ x: 0, y: 0 }, { x: 50, y: 40 });
const arrow: Mark = {
  target: thing,
  about: { type: "SpecificResource", purpose: "linking", source: page, "sf:at": thing.id },
};

const seen = {
  box: { x: 0, y: 0, width: 9, height: 9 },
  path: "",
  from: { x: 0, y: 0, scale: 1 },
};
type OpenDrafts = ReturnType<typeof openDrafts>;
const targetsNow = (drafts: OpenDrafts): Target[] => {
  const item = drafts.now()?.item;
  return item?.motivation === "commenting" ? item.target.filter(({ selector }) => selector) : [];
};
const wordsNow = (drafts: OpenDrafts): string => {
  const item = drafts.now()?.item;
  return item ? wordsOf(item) : "";
};

function draftsWith(mark: Mark) {
  const store = new Map<string, Comment | Reply>();
  const { drafts, dropped } = draftsOver(async ({ item }) => void store.set(item.id, item), {
    kept: (one) => store.get(one),
    forget: (one) => store.delete(one),
  });
  drafts.mark({ mark, gesture: { isJoining: false }, ...seen });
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
  void drafts.undo();
  await new Promise(setImmediate);
  assert.equal(drafts.now(), undefined);
});

test("a drawing without words is gone when the person takes it back", async () => {
  const { drafts, dropped, store } = draftsWith(drawing);
  await drafts.areKept();
  const kept = [...store.keys()];
  void drafts.undo();
  await drafts.close();
  await new Promise(setImmediate);
  assert.equal(drafts.now(), undefined);
  assert.deepEqual([dropped, store.size], [kept, 0]);
});

test("all marks go at once and come back at once, and the words stay as they are now", async () => {
  const { drafts } = draftsWith(drawing);
  drafts.write("Wider");
  const second = { target: { ...drawing.target, id: id(32) } };
  drafts.mark({ mark: second, gesture: { isJoining: true }, ...seen });
  const both = targetsNow(drafts);
  drafts.clearMarks();
  assert.deepEqual(targetsNow(drafts), []);
  drafts.write("Wider, please");
  await drafts.undo();
  assert.deepEqual(targetsNow(drafts), both);
  assert.equal(wordsNow(drafts), "Wider, please");
});

test("an unsent comment that is deleted is gone from the store, and comes back whole", async () => {
  const { drafts, store } = draftsWith(drawing);
  drafts.write("Wider");
  await drafts.areKept();
  const whole = drafts.now()?.item;
  drafts.deleteUnsent();
  await new Promise(setImmediate);
  assert.deepEqual([drafts.now(), store.size], [undefined, 0]);
  await drafts.undo();
  assert.deepEqual(drafts.now()?.item, whole);
  await drafts.close();
  assert.deepEqual([...store.values()], [whole]);
});

test("a program that ends before it answers leaves one comment, not two", async () => {
  const storage = memoryStorage();
  const { person: before } = await openWithOneTab(storage);
  const { drafts: first } = draftsOver(async (edit) => {
    await before.keep(edit.item);
    await Promise.withResolvers<void>().promise;
  });
  first.begin({ item: comment(2, "One") });
  await new Promise(setImmediate);
  first.write("One and two");
  const left = first.leftBehind();
  assert.equal((await storage.load()).unsent.map(wordsOf).join(), "One");

  const { openTab } = await openWithOneTab(storage);
  const { drafts: second } = draftsOver(openTab().keep);
  second.adopt(left);
  await second.areKept();
  assert.equal((await storage.load()).unsent.map(wordsOf).join(), "One and two");
});

test("a change of a sent comment that is deleted comes back as a change", async () => {
  const sent = comment(1, "Wider");
  const kept: (string | undefined)[] = [];
  const { drafts } = draftsOver(async ({ basedOn }) => void kept.push(basedOn), { sent });
  drafts.begin({ item: sent });
  drafts.write("Wider, please");
  await drafts.areKept();
  drafts.deleteUnsent();
  await drafts.undo();
  assert.equal(wordsNow(drafts), "Wider, please");
  await drafts.close();
  assert.deepEqual(kept, [contentOf(sent), contentOf(sent)]);
});

test("what was sent is not undone", async () => {
  let sent = comment(9, "");
  const { drafts } = draftsOver(
    async ({ item }) => {
      sent = item as Comment;
    },
    { isSent: ({ id: one }) => (one === sent.id ? sent : undefined) },
  );
  drafts.mark({ mark: drawing, gesture: { isJoining: false }, ...seen });
  const [first] = targetsNow(drafts);
  assert.ok(first);
  drafts.mark({ mark: drawnAt(7, first.id), gesture: { isChange: true }, ...seen });
  assert.ok(drafts.canUndo());
  await drafts.close();
  assert.equal(drafts.canUndo(), false);
  drafts.begin({ item: sent });
  await drafts.undo();
  assert.deepEqual(targetsNow(drafts), [], "the shape from before it was sent stays away");
});

const drawnAt = (step: number, one: string): Mark => ({
  target: { ...drawnOn({ x: 0, y: 0 }, { x: step + 1, y: 40 }).target, id: one },
});
const acts = {
  mark(drafts: OpenDrafts, step: number): void {
    const gesture = { isJoining: true };
    drafts.mark({ mark: drawnAt(step, id(100 + step)), gesture, ...seen });
  },
  change(drafts: OpenDrafts, step: number): void {
    const [first] = targetsNow(drafts);
    if (first) {
      drafts.mark({ mark: drawnAt(step, first.id), gesture: { isChange: true }, ...seen });
    }
  },
  clear: (drafts: OpenDrafts): void => drafts.clearMarks(),
  delete: (drafts: OpenDrafts): void => drafts.deleteUnsent(),
};
const steps = fc.array(
  fc.constantFrom<keyof typeof acts | "write">("mark", "change", "write", "clear", "delete"),
  { maxLength: 14 },
);
const markedNow = (drafts: OpenDrafts) =>
  ({ comment: drafts.now()?.item.id, targets: targetsNow(drafts) }) as const;

test("undo goes back through all marks in any order of steps, and never touches the words", async () => {
  await fc.assert(
    fc.asyncProperty(steps, async (all) => {
      const { drafts } = draftsWith(drawing);
      const before: ReturnType<typeof markedNow>[] = [];
      const words = new Map<string | undefined, string>();
      for (const [step, act] of all.entries()) {
        const last = markedNow(drafts);
        if (act === "write") {
          drafts.write(`Words ${step}`);
          words.set(last.comment, wordsNow(drafts));
        } else {
          acts[act](drafts, step);
          before.push(...(isDeepStrictEqual(last, markedNow(drafts)) ? [] : [last]));
        }
        await (step % 2 === 0 && new Promise(setImmediate));
      }
      for (const expected of before.toReversed()) {
        await drafts.undo();
        assert.deepEqual(targetsNow(drafts), expected.targets);
        assert.equal(wordsNow(drafts), words.get(drafts.now()?.item.id) ?? "");
      }
    }),
    { numRuns: 400 },
  );
});
