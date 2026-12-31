import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { filesOf } from "../../core/files.ts";
import { comment, id } from "../../core/fixtures/conversation.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import { openDrafts } from "./drafts.ts";

const draftsOver = (
  session: Pick<DocumentSession, "keep" | "keepFile" | "send">,
  kept: (id: string) => Comment | Reply | undefined = () => undefined,
) =>
  openDrafts({
    session: {
      ...session,
      setWriting: () => undefined,
    } as Partial<DocumentSession> as DocumentSession,
    pictures: {
      begin: () => ({ snapshot: undefined as never, files: new Map() }),
      take: () => Promise.reject(new Error("Nobody asks for one.")),
    },
    kept,
    isLost: () => false,
    explain: String,
    changed: () => undefined,
  });

test("words are safe while a file is still on its way", async () => {
  const kept: string[] = [];
  const drafts = draftsOver({
    keep: async (item) => void kept.push(wordsOf(item)),
    keepFile: () => new Promise(() => undefined),
    send: async () => undefined,
  });
  drafts.begin({ item: comment(1, "One") });
  drafts.attach(id(2), new File(["a"], "a.txt"));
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
        async keep(item) {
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
            drafts.attach(id(at + 2), new File(["a"], "a.txt"));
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
    // Why: about one order in seventy is one that once lost a file.
    { numRuns: 500 },
  );
});

test("a window without a change of its own shows what another window changed", async () => {
  let stored: Comment | Reply | undefined;
  const windows: ReturnType<typeof draftsOver>[] = [];
  const openWindow = (): ReturnType<typeof draftsOver> => {
    const opened = draftsOver(
      {
        async keep(item) {
          stored = { ...item, modified: "2026-12-30T12:00:00.000Z" };
          for (const one of windows) {
            one.hearKept();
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
  const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn += 1) {
      await setImmediate();
    }
  };
  const [first, second] = [openWindow(), openWindow()];
  first.begin({ item: comment(1, "One") });
  await settled();
  second.begin({ item: stored as Comment });
  first.attach(id(2), new File(["a"], "a.txt"));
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
      keep: async (item) => {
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
