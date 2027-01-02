import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { hasBody } from "../../core/annotation.ts";
import type { FrameMark } from "../../core/contracts.ts";
import type { Edit } from "../../core/edit.ts";
import { filesOf, type NoScreenshot, snapshotsOf } from "../../core/files.ts";
import { comment, id, snapshot, target } from "../../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../../core/fixtures/window.ts";
import type { Comment, Reply, Snapshot } from "../../core/generated/feedback-log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import { Refused } from "../../core/refused.ts";
import { textOf, withText } from "../../core/text.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { openDrafts } from "./drafts.ts";
import { noPictures } from "./fixtures/pictures.ts";

const runsThatFoundLostFiles = 500;
const aFile = { name: "a.txt", type: "text/plain", content: new Blob(["a"]) };

interface SessionOfDrafts extends Omit<Partial<DocumentSession>, "keep" | "drop"> {
  keep(edit: Edit): Promise<void>;
  drop?(edit: Edit): Promise<void>;
}
const draftsOver = (
  session: SessionOfDrafts & Pick<DocumentSession, "keepFile" | "send">,
  kept: (id: string) => Comment | Reply | undefined = () => undefined,
  pictures = noPictures,
  isDisconnected = () => false,
) =>
  openDrafts({
    session: {
      setWriting: () => undefined,
      setUnsaved: () => undefined,
      ...session,
    } as Partial<DocumentSession> as DocumentSession,
    pictures,
    kept,
    sent: () => undefined,
    connection: () => (isDisconnected() ? "disconnected" : "connected"),
    explain: String,
    changed: () => undefined,
  });

test("words are safe while a file is still on its way", async () => {
  const kept: string[] = [];
  const drafts = draftsOver({
    keep: async ({ item }) => void kept.push(textOf(item)),
    keepFile: () => new Promise(() => undefined),
    send: async () => undefined,
  });
  drafts.begin({ item: comment(1, "One") });
  drafts.attach(id(2), aFile);
  await setImmediate();
  await setImmediate();
  drafts.write("One and two");
  await setImmediate();
  await setImmediate();
  assert.equal(kept.at(-1), "One and two");
});

test("words that are deleted while they are saved do not come back", async () => {
  const stored = new Map<string, Comment | Reply>();
  const firstSave = Promise.withResolvers<void>();
  const drafts = draftsOver(
    {
      async keep({ item }) {
        await firstSave.promise;
        stored.set(item.id, item);
      },
      keepFile: async () => undefined,
      send: async () => undefined,
    },
    (one) => stored.get(one),
  );
  drafts.begin({ item: comment(1, "") });
  drafts.write("One");
  drafts.write("");
  firstSave.resolve();
  await settled();
  assert.deepEqual([...stored.values()].map(textOf), [""]);
});

test("a file is called saved only when the words that name it are stored too", async () => {
  const named = Promise.withResolvers<void>();
  const drafts = draftsOver({
    keep: ({ item }) => (filesOf(item).length > 0 ? named.promise : Promise.resolve()),
    keepFile: async () => undefined,
    send: async () => undefined,
  });
  drafts.begin({ item: comment(1, "One") });
  drafts.attach(id(2), aFile);
  await settled();
  assert.equal(drafts.trouble(), "Saving file…");
  named.resolve();
  await settled();
  assert.equal(drafts.trouble(), "");
});

test("what is sent is whole, in whatever order words and files arrive", async () => {
  const steps = fc.array(fc.constantFrom("write", "attach"), { minLength: 1, maxLength: 5 });
  await fc.assert(
    fc.asyncProperty(fc.scheduler(), steps, async (arrivals, all) => {
      const stored = new Map<string, Comment | Reply>();
      const sent: (Comment | Reply | undefined)[] = [];
      const drafts = draftsOver({
        async keep({ item }) {
          await arrivals.schedule(Promise.resolve(), "words");
          stored.set(item.id, item);
        },
        keepFile: async () => arrivals.schedule(Promise.resolve(), "file"),
        send: async ([first]) => void sent.push(stored.get(first ?? "")),
      });
      drafts.begin({ item: comment(1, "0") });
      let isOver = false;
      const person = (async () => {
        for (const [at, step] of all.entries()) {
          await arrivals.schedule(Promise.resolve(), step);
          if (step === "write") {
            drafts.write(`${at + 1}`);
          } else {
            drafts.attach(id(at + 2), aFile);
          }
        }
        await drafts.send();
      })().finally(() => {
        isOver = true;
      });
      while (!isOver) {
        await setImmediate();
        if (arrivals.count() > 0) {
          await arrivals.waitNext(1);
        }
      }
      await person;
      const files = all.flatMap((step, at) => (step === "attach" ? [id(at + 2)] : []));
      const words = `${all.lastIndexOf("write") + 1}`;
      assert.deepEqual(
        sent.map((item) => item && { words: textOf(item), files: filesOf(item) }),
        [{ words, files }],
      );
    }),
    { numRuns: runsThatFoundLostFiles },
  );
});

test("a window without a change of its own shows what another window changed", async () => {
  let stored: Comment | Reply | undefined;
  const windows: ReturnType<typeof draftsOver>[] = [];
  const openWindow = (): ReturnType<typeof draftsOver> => {
    const opened = draftsOver(
      {
        async keep({ item }) {
          stored = { ...item, modified: "2026-12-30T12:00:00.000Z" };
          for (const one of windows) {
            one.follow();
          }
        },
        keepFile: async () => undefined,
        send: async () => undefined,
      },
      () => stored,
    );
    windows.push(opened);
    return opened;
  };
  const [first, second] = [openWindow(), openWindow()];
  first.begin({ item: comment(1, "One") });
  await settled();
  second.begin({ item: stored as Comment });
  first.attach(id(2), aFile);
  await settled();
  second.write("One and two");
  await settled();
  for (const one of [stored, first.now()?.item, second.now()?.item]) {
    assert.deepEqual(one && [textOf(one), filesOf(one)], ["One and two", [id(2)]]);
  }
});

test("words that go with a comment while it is sent do not stay in its field", async () => {
  let stored: Comment | Reply | undefined;
  const arrives = Promise.withResolvers<void>();
  const drafts = draftsOver(
    {
      keep: async ({ item }) => {
        stored = item;
      },
      keepFile: async () => undefined,
      send: () => arrives.promise,
    },
    () => stored,
  );
  const said = comment(1, "One");
  drafts.begin({ item: said });
  const sending = drafts.send();
  await setImmediate();
  drafts.begin({ item: withText(said, "One and two") });
  await setImmediate();
  stored = undefined;
  arrives.resolve();
  await sending;
  assert.equal(drafts.now(), undefined);
});

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 9; turn += 1) {
    await setImmediate();
  }
};
function storeOf() {
  const stored = new Map<string, Comment | Reply>();
  const sent: (Comment | Reply | undefined)[] = [];
  const session: Parameters<typeof draftsOver>[0] = {
    keep: async ({ item }) => void stored.set(item.id, item),
    keepFile: async () => undefined,
    send: async ([first]) => void sent.push(stored.get(first ?? "")),
    drop: async ({ item }) => void stored.delete(item.id),
  };
  return { stored, sent, session, kept: (one: string) => stored.get(one) };
}

const isShown = ({ now }: ReturnType<typeof draftsOver>, words: string): void => {
  const { item = comment(1, "") } = now() ?? {};
  assert.equal(textOf(item), words);
};

test("older words are not sent when the newer ones cannot be stored", async () => {
  const { stored, sent, session, kept } = storeOf();
  let isFull = false;
  const keep: typeof session.keep = (edit) =>
    isFull ? Promise.reject(new Error("The store is full.")) : session.keep(edit);
  const drafts = draftsOver({ ...session, keep }, kept);
  drafts.begin({ item: comment(1, "") });
  drafts.write("Wide");
  await settled();
  isFull = true;
  drafts.write("Wider");
  await drafts.send();
  await settled();
  assert.deepEqual([[...stored.values()].filter(hasBody).map(textOf), sent], [["Wide"], []]);
  isShown(drafts, "Wider");
});

test("older words are not sent either when the tool renews itself meanwhile", async () => {
  const { stored, sent, session, kept } = storeOf();
  const refuses = Promise.withResolvers<void>();
  const old = draftsOver({ ...session, keep: () => refuses.promise }, kept);
  stored.set(id(1), comment(1, "Wide"));
  old.begin({ item: comment(1, "Wide") });
  old.write("Wider");
  const sending = old.send();
  await settled();
  const left = old.leftBehind();
  assert.deepEqual(left.toSend, [id(1)]);
  const isFull = new Error("The store is full.");
  refuses.reject(isFull);
  await sending;
  const next = draftsOver({ ...session, keep: () => Promise.reject(isFull) }, kept);
  next.adopt(left);
  await settled();
  assert.deepEqual(
    sent.flatMap((item) => item ?? []),
    [],
  );
  isShown(next, "Wider");
});

test("without a connection closing leaves the words where they are, and sends nothing later", async () => {
  const { sent, session, kept } = storeOf();
  const connection = Promise.withResolvers<void>();
  let isLost = true;
  const keep: typeof session.keep = async (edit) => {
    await connection.promise;
    await session.keep(edit);
  };
  const drafts = draftsOver({ ...session, keep }, kept, noPictures, () => isLost);
  drafts.begin({ item: comment(1, "") });
  drafts.write("Wider");
  let answer: unknown = "none yet";
  void drafts.close().then((given) => {
    answer = given;
  });
  await settled();
  assert.equal(answer, false);
  isShown(drafts, "Wider");
  isLost = false;
  connection.resolve();
  await settled();
  assert.deepEqual(sent, []);
  isShown(drafts, "Wider");
});

for (const next of ["is sent", "gives way to another"]) {
  test(`a picture belongs to the comment it was taken for, also when that one ${next}`, async () => {
    const { stored, sent, session, kept } = storeOf();
    const drafts = draftsOver(session, kept);
    const { promise: content, resolve: arrives } = Promise.withResolvers<Blob>();
    drafts.begin({ item: comment(1, "One") });
    drafts.attach(id(3), { name: "page.png", type: "image/png", content });
    const sending = next === "is sent" ? drafts.send() : undefined;
    drafts.begin({ item: comment(2, "Two") });
    await settled();
    arrives(new Blob(["a"]));
    await settled();
    await sending;
    const [asking, other] = [sent[0] ?? stored.get(id(1)), stored.get(id(2))];
    assert.deepEqual(
      [asking, other].map((one) => one && filesOf(one)),
      [[id(3)], []],
    );
  });
}

test("what cannot be stored is named", async () => {
  const { sent, session, kept } = storeOf();
  const keepFile = async (): Promise<never> => {
    throw new Refused("file-unreadable", "");
  };
  const drafts = draftsOver({ ...session, keepFile }, kept);
  drafts.begin({ item: comment(1, "One") });
  drafts.attach(id(2), aFile);
  const content = Promise.reject(new Refused("no-picture", "private"));
  drafts.attach(id(3), { name: "page.png", type: "image/png", content });
  await drafts.send();
  assert.deepEqual(
    sent.map((one) => one?.["sf:missingFiles"]?.toSorted()),
    [["a.txt", "page.png"]],
  );
});

const withPicture = (words: string): Comment => {
  const state = { ...snapshot(3), "sf:unmarked": id(4) };
  return comment(1, words, { target: [{ ...target(2), state }] });
};
test("a page that goes before its picture is stored leaves the reason", async () => {
  const { stored, session, kept } = storeOf();
  const arrives = Promise.withResolvers<Blob>();
  const drafts = draftsOver(session, kept);
  const state = (): Snapshot | undefined => snapshotsOf(stored.get(id(1)) ?? comment(1, ""))[0];
  drafts.adopt({
    unsaved: [{ item: withPicture("One") }],
    unstored: new Map([[id(4), { name: "page.png", content: arrives.promise }]]),
  });
  await settled();
  assert.equal(state()?.["sf:noScreenshot"], "unfinished");
  arrives.resolve(new Blob(["a"]));
  await settled();
  assert.deepEqual([state()?.["sf:noScreenshot"], state()?.["sf:unmarked"]], [undefined, id(4)]);
});

const reasonsOfCamera: Readonly<Record<Exclude<NoScreenshot, "failed" | "unfinished">, true>> = {
  private: true,
  "late-waiting": true,
  "late-finding": true,
  "late-hiding": true,
  "late-capturing": true,
  "late-showing": true,
};
for (const why of Object.keys(reasonsOfCamera)) {
  test(`a screenshot that is missing because of "${why}" says so`, async () => {
    const { stored, session, kept } = storeOf();
    const arrives = Promise.withResolvers<Blob>();
    draftsOver(session, kept).adopt({
      unsaved: [{ item: withPicture("One") }],
      unstored: new Map([[id(4), { name: "page.png", content: arrives.promise }]]),
    });
    await settled();
    arrives.reject(new Refused("no-picture", why));
    await settled();
    const [told] = snapshotsOf(stored.get(id(1)) ?? comment(1, ""));
    assert.equal(told?.["sf:noScreenshot"], why);
  });
}

test("a tool that has handed over its comments saves nothing more, and two windows keep both", async () => {
  const storage = memoryStorage();
  const { openTab } = await openWithOneTab(storage);
  const told: unknown[] = [];
  function openWindow() {
    const tab = openTab();
    const shown = windowIn(tab);
    const kept = (one: string) =>
      shown()
        .drafts.filter(hasBody)
        .find((item) => item.id === one);
    const hold = (held: unknown): unknown => told.push(held);
    return draftsOver(
      {
        keep: tab.keep,
        keepFile: async () => undefined,
        send: tab.send,
        setWriting: hold,
        setUnsaved: hold,
      },
      kept,
    );
  }
  const inStore = async (): Promise<string[]> =>
    (await storage.load()).drafts.filter(hasBody).map(textOf).toSorted();
  const picture = Promise.withResolvers<Blob>();
  const old = openWindow();
  old.adopt({
    unsaved: [{ item: withPicture("Half") }],
    unstored: new Map([[id(4), { name: "page.png", content: picture.promise }]]),
  });
  await settled();
  const other = openWindow();
  other.begin({ item: withPicture("Half") });
  await settled();
  assert.deepEqual(await inStore(), ["Half"]);

  const left = old.leftBehind();
  const toldBefore = told.length;
  picture.reject(new Error("The old tool is gone."));
  await settled();
  const toldAfter = told.length;
  const next = openWindow();
  next.adopt(left);
  next.begin({ item: withPicture("Half") });
  next.write("Half written");
  await settled();
  assert.deepEqual(await inStore(), ["Half written"]);
  assert.equal(toldAfter, toldBefore);

  other.write("Half, said elsewhere");
  await settled();
  assert.deepEqual(await inStore(), ["Half written", "Half, said elsewhere"]);
});

for (const way of ["send", "sendAll"] as const) {
  test(`what waits for its picture when the tool renews itself is sent whole, after "${way}"`, async () => {
    const { stored, sent, session, kept } = storeOf();
    const picture = Promise.withResolvers<Blob>();
    const old = draftsOver(session, kept);
    old.begin({ item: comment(1, "One") });
    old.attach(id(3), { name: "page.png", type: "image/png", content: picture.promise });
    await settled();
    const sending = way === "send" ? old.send() : old.sendAll(() => [...stored.keys()]);
    const left = old.leftBehind();
    picture.resolve(new Blob(["a"]));
    await sending;
    assert.deepEqual(sent, []);
    const next = draftsOver(session, kept);
    next.adopt(left);
    await settled();
    assert.deepEqual(
      sent.map((item) => item && [textOf(item), filesOf(item)]),
      [["One", [id(3)]]],
    );
  });
}

test("a mark whose file was lost goes with its mark, and not when it is closed", async () => {
  const { stored, session, kept } = storeOf();
  const item = comment(1, "", { target: [target(2)], "sf:missingFiles": ["a.txt"] });
  stored.set(item.id, item);
  const drafts = draftsOver(session, kept);
  drafts.begin({ item });
  await drafts.close();
  assert.ok(stored.has(item.id));
  drafts.begin({ item });
  drafts.clearMarks();
  await settled();
  assert.equal(stored.size, 0);
});

const markAt = (number: number, isJoining = false): FrameMark => ({
  mark: { target: target(number) },
  gesture: { isJoining },
  box: { x: 0, y: 0, width: 9, height: 9 },
  path: "",
  from: { x: 0, y: 0, scale: 1 },
});
function waitingPictures() {
  const arrivals: PromiseWithResolvers<Blob>[] = [];
  const pictures: typeof noPictures = {
    ...noPictures,
    begin() {
      const arrives = Promise.withResolvers<Blob>();
      arrivals.push(arrives);
      const unmarked = id(40 + arrivals.length);
      return {
        snapshot: { ...snapshot(50 + arrivals.length), "sf:unmarked": unmarked },
        files: new Map([[unmarked, { name: "page.png", content: arrives.promise }]]),
      };
    },
  };
  return { arrivals, pictures };
}
function withWaitingPictures(deletion = Promise.resolve()) {
  const { stored, session, kept } = storeOf();
  const drop = async (edit: Edit): Promise<void> => {
    await deletion;
    await session.drop?.(edit);
  };
  const { arrivals, pictures } = waitingPictures();
  const files: string[] = [];
  const keepFile = async (file: string): Promise<void> => void files.push(file);
  const drafts = draftsOver({ ...session, drop, keepFile }, kept, pictures);
  const markOn = (number: number): void => drafts.mark(markAt(number, true));
  const pictureNow = () =>
    [...stored.values()]
      .flatMap(snapshotsOf)
      .map((one) => one["sf:unmarked"] ?? one["sf:noScreenshot"]);
  return { drafts, stored, files, arrivals, markOn, pictureNow };
}

test("a mark that is dismissed without words goes, and Undo brings it back", async () => {
  const { drafts, stored, arrivals, markOn, pictureNow } = withWaitingPictures();
  markOn(2);
  markOn(3);
  for (const { resolve } of arrivals) {
    resolve(new Blob(["a"]));
  }
  await settled();
  drafts.dismiss();
  await settled();
  assert.deepEqual([drafts.now(), stored.size], [undefined, 0]);
  await drafts.undo();
  void drafts.add();
  await settled();
  assert.deepEqual([stored.size, pictureNow()], [1, [id(41), id(42)]]);
});

const marksNow = (item: Comment | Reply | undefined): unknown[] =>
  item?.motivation === "commenting" ? item.target.map(({ selector }) => selector) : [];

test("one mark of a comment that is not open is deleted, and comes back, while another is written", async () => {
  const { drafts, stored, markOn } = withWaitingPictures();
  markOn(2);
  markOn(3);
  drafts.write("Two marks");
  void drafts.add();
  await settled();
  const [first] = stored.values();
  assert.ok(first?.motivation === "commenting");
  const before = marksNow(first);
  markOn(4);
  drafts.write("Another");
  await settled();
  const openNow = drafts.now()?.item.id;

  drafts.deleteMark(first.id, first.target[0].id);
  await settled();
  const deletion = drafts.lastDeletion();
  assert.ok(deletion);
  assert.deepEqual(marksNow(stored.get(first.id)), before.slice(1));
  assert.equal(drafts.now()?.item.id, openNow);
  await drafts.undo();
  await settled();
  assert.deepEqual(marksNow(stored.get(first.id)), before);
  assert.equal(drafts.lastDeletion(), undefined);
  assert.equal(drafts.now()?.item.id, openNow);
  await drafts.redo();
  await settled();
  assert.deepEqual(marksNow(stored.get(first.id)), before.slice(1));
  assert.equal(drafts.now()?.item.id, openNow);
});

test("deletions are taken back one after another, and a mark that is dismissed is none", async () => {
  const { drafts, stored, markOn } = withWaitingPictures();
  for (const words of ["One", "Two"]) {
    markOn(words === "One" ? 2 : 3);
    drafts.write(words);
    void drafts.add();
    await settled();
  }
  const wordsNow = (): string[] =>
    [...stored.values()].map(textOf).toSorted((one, other) => one.localeCompare(other));
  const [one, two] = stored.values();
  assert.ok(one && two);
  for (const { id: deleted } of [one, two]) {
    drafts.deleteDraft(deleted);
    await settled();
  }
  assert.deepEqual(wordsNow(), []);
  const last = drafts.lastDeletion();
  await drafts.undo();
  await settled();
  assert.deepEqual(wordsNow(), ["Two"]);
  assert.ok(drafts.lastDeletion());
  assert.notEqual(drafts.lastDeletion(), last);
  await drafts.undo();
  await settled();
  assert.deepEqual(wordsNow(), ["One", "Two"]);
  assert.equal(drafts.lastDeletion(), undefined);

  markOn(4);
  await settled();
  drafts.dismiss();
  await settled();
  assert.ok(drafts.canUndo());
  assert.equal(drafts.lastDeletion(), undefined);
});

test("a comment that is deleted while it is not open comes back closed", async () => {
  const { drafts, stored, markOn } = withWaitingPictures();
  markOn(2);
  drafts.write("One");
  void drafts.add();
  await settled();
  const [one] = stored.values();
  assert.ok(one);
  drafts.deleteDraft(one.id);
  await settled();
  assert.equal(stored.size, 0);
  await drafts.undo();
  await settled();
  assert.deepEqual([...stored.values()].map(textOf), ["One"]);
  assert.equal(drafts.now(), undefined);
});

test("a comment that is not open is sent, and the open one stays", async () => {
  const sent: string[] = [];
  const stored = new Map<string, Comment | Reply>();
  const drafts = draftsOver(
    {
      keep: async ({ item }) => void stored.set(item.id, item),
      keepFile: async () => undefined,
      send: async (ids) => void sent.push(...ids),
    },
    (one) => stored.get(one),
  );
  drafts.begin({ item: comment(1, "One") });
  await settled();
  await drafts.close();
  drafts.begin({ item: comment(2, "Two") });
  await settled();
  assert.equal(await drafts.send(id(1)), undefined);
  assert.deepEqual([sent, drafts.now()?.item.id], [[id(1)], id(2)]);
});

test("without a connection Undo brings back a mark at once, with its words too", async () => {
  const waiting = new Promise<void>(() => undefined);
  const drafts = draftsOver(
    { keep: () => waiting, drop: () => waiting, keepFile: () => waiting, send: () => waiting },
    undefined,
    undefined,
    () => true,
  );
  for (const words of ["", "Wider"]) {
    drafts.mark(markAt(2, false));
    drafts.write(words);
    await settled();
    drafts.deleteDraft();
    await settled();
    assert.equal(drafts.now(), undefined);
    void drafts.undo();
    await settled();
    assert.equal(textOf(drafts.now()?.item ?? assert.fail("It did not come back")), words);
    drafts.deleteDraft();
    await settled();
  }
});

test("a deletion is what Undo takes back, also when another comment opens in its place", async () => {
  const waiting = new Promise<void>(() => undefined);
  const drafts = draftsOver(
    { keep: () => waiting, drop: () => waiting, keepFile: () => waiting, send: () => waiting },
    undefined,
    undefined,
    () => true,
  );
  drafts.mark(markAt(2, false));
  drafts.write("One");
  drafts.mark(markAt(3, false));
  await settled();
  const last = drafts.now()?.item.id;
  drafts.deleteDraft();
  await settled();
  assert.equal(textOf(drafts.now()?.item ?? assert.fail("None opened")), "One");
  assert.ok(drafts.lastDeletion());
  void drafts.undo();
  await settled();
  assert.equal(drafts.now()?.item.id, last);
});

for (const [what, act] of [
  ["was added", (drafts) => void drafts.add()],
  ["has words", (drafts) => drafts.write("One")],
  ["has a file", (drafts) => drafts.attach(id(9), aFile)],
] as const satisfies [string, (drafts: ReturnType<typeof draftsOver>) => void][]) {
  test(`a mark that ${what} stays when it is dismissed`, async () => {
    const { drafts, stored, markOn } = withWaitingPictures();
    markOn(2);
    act(drafts);
    await settled();
    const [item] = stored.values();
    assert.ok(item);
    drafts.begin({ item });
    drafts.dismiss();
    await settled();
    assert.ok(stored.has(item.id));
  });
}

test("a mark that is undone while its screenshot is on the way leaves neither", async () => {
  const { drafts, stored, files, arrivals, markOn } = withWaitingPictures();
  markOn(2);
  await settled();
  await drafts.undo();
  arrivals[0]?.resolve(new Blob(["a"]));
  await settled();
  assert.deepEqual([drafts.now(), stored.size, files], [undefined, 0, []]);
});

test("a mark that comes back by redo has its screenshot again, also one that was on the way", async () => {
  const { drafts, files, arrivals, markOn, pictureNow } = withWaitingPictures();
  markOn(2);
  await settled();
  await drafts.undo();
  arrivals[0]?.resolve(new Blob(["a"]));
  await settled();
  assert.deepEqual(files, []);
  await drafts.redo();
  void drafts.add();
  await settled();
  assert.deepEqual([pictureNow(), files], [[id(41)], [id(41)]]);
});

test("the mark that stays keeps its screenshot when the next one is undone", async () => {
  const { drafts, files, arrivals, markOn, pictureNow } = withWaitingPictures();
  markOn(2);
  drafts.write("One");
  markOn(3);
  await settled();
  assert.deepEqual(pictureNow(), ["unfinished", "unfinished"]);
  await drafts.undo();
  await settled();
  assert.deepEqual(pictureNow(), ["unfinished"]);
  for (const { resolve } of arrivals) {
    resolve(new Blob(["a"]));
  }
  await settled();
  assert.deepEqual([pictureNow(), files], [[id(41)], [id(41)]]);
});

for (const [name, end, expected] of [
  ["arrives", ({ resolve }) => resolve(new Blob(["a"])), id(41)],
  ["is refused", ({ reject }) => reject(new Refused("no-picture", "private")), "private"],
] as const satisfies [string, (one: PromiseWithResolvers<Blob>) => void, string][]) {
  test(`a deleted comment comes back whole when its screenshot ${name} meanwhile`, async () => {
    const { drafts, stored, arrivals, markOn, pictureNow } = withWaitingPictures();
    markOn(2);
    drafts.write("One");
    await settled();
    drafts.deleteDraft();
    await settled();
    assert.equal(stored.size, 0);
    end(arrivals[0] ?? assert.fail());
    await settled();
    await drafts.undo();
    await settled();
    assert.deepEqual(pictureNow(), [expected]);
  });
}

test("marks that come back while their deletion is on the way keep their screenshot", async () => {
  const deletion = Promise.withResolvers<void>();
  const { drafts, files, arrivals, markOn, pictureNow } = withWaitingPictures(deletion.promise);
  markOn(2);
  drafts.clearMarks();
  void drafts.undo();
  arrivals[0]?.resolve(new Blob(["a"]));
  await settled();
  deletion.resolve();
  await settled();
  drafts.write("One");
  await settled();
  assert.deepEqual([pictureNow(), files], [[id(41)], [id(41)]]);
});

const isBeforeItsTime = async (context: TestContext, done: Promise<unknown>, limit: number) => {
  let isDone = false;
  void done.then(() => {
    isDone = true;
  });
  await settled();
  const isDoneAtOnce = isDone;
  context.mock.timers.tick(limit);
  await settled();
  return { isDoneAtOnce, isDone };
};

for (const what of ["taken", "stored"] as const) {
  test(`a comment that is sent leaves out a screenshot that is not ${what} soon`, async (context) => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const { stored, sent, session, kept } = storeOf();
    const { pictures, arrivals } = waitingPictures();
    const keepFile = (): Promise<void> => new Promise(() => undefined);
    const drafts = draftsOver({ ...session, keepFile }, kept, pictures);
    drafts.mark(markAt(2));
    drafts.write("Wider");
    if (what === "stored") {
      arrivals[0]?.resolve(new Blob(["a"]));
    }
    await settled();
    const { item } = drafts.now() ?? {};
    const sending = drafts.send();
    assert.equal(drafts.isBeingSent(item?.id ?? ""), true);
    const seen = await isBeforeItsTime(context, sending, 4000);
    assert.deepEqual(seen, { isDoneAtOnce: false, isDone: true });
    assert.equal(drafts.isBeingSent(item?.id ?? ""), false);
    assert.deepEqual(
      sent.map((one) => one && [textOf(one), snapshotsOf(one)[0]?.["sf:noScreenshot"]]),
      [["Wider", "late-capturing"]],
    );
    assert.equal(stored.size, 1);
  });
}

for (const way of ["send", "sendAll"] as const) {
  test(`a file that the person adds is waited for, however long it takes, after "${way}"`, async (context) => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const { stored, sent, session, kept } = storeOf();
    const arrives = Promise.withResolvers<Blob>();
    const drafts = draftsOver(session, kept);
    drafts.begin({ item: comment(1, "One") });
    drafts.attach(id(3), { ...aFile, content: arrives.promise });
    const sending = way === "send" ? drafts.send() : drafts.sendAll(() => [...stored.keys()]);
    const seen = await isBeforeItsTime(context, sending, 60_000);
    assert.deepEqual([seen.isDone, drafts.isBeingSent(id(1)), sent], [false, true, []]);
    arrives.resolve(new Blob(["a"]));
    await sending;
    assert.deepEqual(
      sent.map((one) => one && filesOf(one)),
      [[id(3)]],
    );
  });
}

test("a screenshot of another comment does not hold up the one that is sent", async () => {
  const { sent, session, kept } = storeOf();
  const { pictures, arrivals } = waitingPictures();
  const drafts = draftsOver(session, kept, pictures);
  drafts.mark(markAt(2));
  drafts.write("Slow");
  void drafts.close();
  drafts.mark(markAt(3));
  drafts.write("Quick");
  arrivals[1]?.resolve(new Blob(["a"]));
  await drafts.send();
  assert.deepEqual(
    sent.map((one) => one && [textOf(one), filesOf(one)]),
    [["Quick", [id(42)]]],
  );
});

test("without a connection nothing is called being sent", async () => {
  const { session, kept } = storeOf();
  const keep: typeof session.keep = () => new Promise(() => undefined);
  const drafts = draftsOver({ ...session, keep }, kept, noPictures, () => true);
  drafts.begin({ item: comment(1, "") });
  drafts.write("One");
  void drafts.send();
  assert.equal(drafts.isBeingSent(id(1)), false);
});
