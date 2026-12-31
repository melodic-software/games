import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { filesOf, snapshotsOf } from "../../core/files.ts";
import { at, comment, id, target } from "../../core/fixtures/conversation.ts";
import type { Comment, Reply, Snapshot } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";
import { noPictures } from "./fixtures/pictures.ts";

const runsThatFoundLostFiles = 500;
const aFile = { name: "a.txt", type: "text/plain", content: new Blob(["a"]) };

const draftsOver = (
  session: Pick<DocumentSession, "keep" | "keepFile" | "send"> & Partial<DocumentSession>,
  kept: (id: string) => Comment | Reply | undefined = () => undefined,
) =>
  openDrafts({
    session: {
      ...session,
      setWriting: () => undefined,
      setUnsaved: () => undefined,
    } as Partial<DocumentSession> as DocumentSession,
    pictures: noPictures,
    kept,
    sent: () => undefined,
    isLost: () => false,
    explain: String,
    changed: () => undefined,
  });

test("words are safe while a file is still on its way", async () => {
  const kept: string[] = [];
  const drafts = draftsOver({
    keep: async ({ item }) => void kept.push(wordsOf(item)),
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
        sent.map((item) => item && { words: wordsOf(item), files: filesOf(item) }),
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
    assert.deepEqual(one && [wordsOf(one), filesOf(one)], ["One and two", [id(2)]]);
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
  drafts.begin({ item: withWords(said, "One and two") });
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
    sent.map((one) => one?.["sf:missing"]?.toSorted()),
    [["a.txt", "page.png"]],
  );
});

const withPicture = (words: string): Comment => {
  const state = { type: "TimeState", id: id(3), sourceDate: at(0), "sf:unmarked": id(4) } as const;
  return comment(1, words, { target: [{ ...target(2), state: state as Snapshot }] });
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
  assert.equal(state()?.["sf:noPicture"], "unfinished");
  arrives.resolve(new Blob(["a"]));
  await settled();
  assert.deepEqual([state()?.["sf:noPicture"], state()?.["sf:unmarked"]], [undefined, id(4)]);
});

test("a mark whose file was lost goes with its mark, and not when it is closed", async () => {
  const { stored, session, kept } = storeOf();
  const item = comment(1, "", { target: [target(2)], "sf:missing": ["a.txt"] });
  stored.set(item.id, item);
  const drafts = draftsOver(session, kept);
  drafts.begin({ item });
  await drafts.close();
  assert.ok(stored.has(item.id));
  drafts.begin({ item });
  drafts.undoMark();
  await settled();
  assert.equal(stored.size, 0);
});
