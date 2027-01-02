import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { hasBody, type Item, newReply } from "../../core/annotation.ts";
import type {
  HostCalls,
  PersonSession,
  Push,
  SessionState,
  WriteCalls,
} from "../../core/contracts.ts";
import { contentOf } from "../../core/edit.ts";
import { attachmentsOf, filesOf } from "../../core/files.ts";
import { comment, id, target } from "../../core/fixtures/conversation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { commentThreads, emptyState, merge, newestSent, threadIdOf } from "../../core/log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import { whyNotSent } from "../../core/sendable.ts";
import { shownAfter } from "../../core/session-state.ts";
import { textOf, withText } from "../../core/text.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { word } from "../strings.ts";
import { openDrafts } from "./drafts.ts";
import { fileAtOnce, picturesAtOnce } from "./fixtures/pictures.ts";

const partsOf = (words: string): readonly string[] => words.split(" ").filter(Boolean);
const saidIn = (item: Item): string =>
  hasBody(item)
    ? [textOf(item), ...attachmentsOf(item).map((one) => one.label)].filter(Boolean).join(" ")
    : "";
const quiet = (): Promise<void> => setImmediate();

type Written = Comment | Reply;
interface LateWindow {
  readonly drafts: ReturnType<typeof openDrafts>;
  written(): readonly Written[];
  sent(): readonly Comment[];
  sendAll(): Promise<void>;
  readMail(): Promise<number>;
  leave(): void;
}
function openLateWindow(tab: WriteCalls & Pick<HostCalls, "open">): LateWindow {
  const end = new AbortController();
  let shown: SessionState | undefined;
  const mail: (() => void)[] = [];
  const stateNow = () => merge(emptyState, shown?.events ?? []);
  function hear(push: Push): void {
    if (push.type === "session-state") {
      shown = push.sessionState;
      goOnWith(shown);
    } else {
      shown &&= shownAfter(shown, push);
      drafts.follow();
    }
  }
  function goOnWith({ unsaved, writing }: SessionState): void {
    drafts.adopt({ unsaved, unstored: new Map() });
    const item = writing && drafts.resume(writing);
    if (item) {
      drafts.begin({ item });
    } else if (writing) {
      tab.setWriting(undefined);
    }
  }
  const overWire = (act: () => Promise<void>): Promise<void> =>
    new Promise((resolve, reject) => {
      act().then(
        () => mail.push(resolve),
        (error) => mail.push(() => reject(error)),
      );
    });
  const session: Pick<DocumentSession, keyof WriteCalls> = {
    keep: (edit) => overWire(() => tab.keep(edit)),
    drop: (edit) => overWire(() => tab.drop(edit)),
    keepFile: (id, { name, content }) =>
      overWire(async () => tab.keepFile({ id, name, content: (await content).stream() })),
    send: (ids) => overWire(() => tab.send(ids)),
    setWriting: tab.setWriting,
    setUnsaved: tab.setUnsaved,
  };
  const written = (): readonly Written[] => (shown?.drafts ?? []).filter(hasBody);
  const drafts = openDrafts({
    session,
    pictures: picturesAtOnce,
    kept: (id) => written().find((item) => item.id === id),
    sent: (item) => newestSent(stateNow(), item),
    connection: () => "connected",
    explain: String,
    changed: () => undefined,
  });
  tab.open((push) => mail.push(() => hear(push)), end.signal);
  return {
    leave: () => end.abort(),
    drafts,
    written,
    sent: (): readonly Comment[] => commentThreads(stateNow()).map(({ comment: one }) => one),
    sendAll: () =>
      drafts.sendAll(() =>
        written()
          .filter((item) => !whyNotSent(item, stateNow(), written()))
          .map(({ id }) => id),
      ),
    async readMail(): Promise<number> {
      let read = 0;
      for (let next = mail.shift(); next; next = mail.shift()) {
        next();
        read += 1;
        await quiet();
      }
      return read;
    },
  };
}
class TwoWindows {
  readonly #typed = new Set<string>();
  readonly #files = new Set<string>();
  readonly #attached = new Set<string>();
  readonly #faults: string[] = [];
  #count = 0;
  readonly #everSent = new Set<string>();
  readonly #stored = new Map<string, string>();
  readonly #sent = new Map<string, string>();
  readonly #cleared = new Map<string, string>();
  isRefusing = false;
  isRefused = (_item: Item): boolean => false;
  #tab!: PersonSession;
  #tabs: readonly PersonSession[] = [];
  windows: LateWindow[] = [];

  async open(): Promise<this> {
    const storage = memoryStorage();
    const unlessRefusing =
      <Given extends unknown[]>(write: (...given: Given) => Promise<void>) =>
      async (...given: Given): Promise<void> => {
        if (this.isRefusing) {
          throw new Error("The disk is full.");
        }
        await write(...given);
      };
    const { openTab } = await openWithOneTab({
      ...storage,
      append: unlessRefusing(storage.append),
      keep: unlessRefusing(async (item) => {
        assert.ok(!this.isRefused(item));
        await storage.keep(item);
      }),
      drop: unlessRefusing(storage.drop),
      keepFile: unlessRefusing(async (file) => {
        await storage.keepFile(file);
        this.#files.add(file.id);
      }),
    });
    this.#tab = openTab();
    this.#tab.open((push) => this.#watch(push), new AbortController().signal);
    this.#tabs = [openTab(), openTab()];
    this.windows = this.#tabs.map(openLateWindow);
    await this.readAll();
    return this;
  }

  #watch(push: Push): void {
    if (push.type === "kept") {
      this.#checkVersion(push.item);
    } else if (push.type === "event" && push.event.type === "sent") {
      for (const item of push.event.batch.first.items) {
        this.#checkVersion(item);
        this.#sent.set(item.id, contentOf(item));
        for (const part of partsOf(saidIn(item))) {
          this.#everSent.add(part);
        }
      }
    } else if (push.type === "replaced") {
      for (const [id, words] of this.#sent) {
        this.#cleared.set(id, words);
        this.#stored.delete(id);
      }
      this.#sent.clear();
    }
  }
  #checkVersion(item: Item): void {
    const words = saidIn(item);
    const parts = new Set(partsOf(words));
    for (const file of filesOf(item).filter((one) => !this.#files.has(one))) {
      this.#faults.push(`${file} is named and not there`);
    }
    for (const part of partsOf(this.#stored.get(item.id) ?? "")) {
      if (!parts.has(part) && this.#typed.has(part)) {
        this.#faults.push(`${part} was written over`);
      }
    }
    if (contentOf(item) === this.#cleared.get(item.id)) {
      this.#faults.push(`${words} was cleared and came back`);
    }
    this.#stored.set(item.id, words);
  }

  async turn([which = 0, action = 0, choice = 0]: readonly number[]): Promise<void> {
    const window = this.windows[which % 2] ?? assert.fail();
    const { drafts } = window;
    const all = [...window.written(), ...window.sent()];
    const chosen = all[choice % (all.length || 1)];
    const settled = (done: Promise<unknown>): unknown => done.catch(() => undefined);
    switch (action % 12) {
      case 0:
        this.#write(window, comment(100 + this.#count, ""));
        break;
      case 1:
      case 2:
        if (chosen) {
          drafts.begin({ item: chosen });
        }
        break;
      case 3:
        if (chosen) {
          this.#write(window, newReply(threadIdOf(chosen)));
        }
        break;
      case 4:
        settled(drafts.close());
        break;
      case 5:
        settled(drafts.send());
        break;
      case 6:
        settled(window.sendAll());
        break;
      case 7:
        settled(this.#tab.clear());
        break;
      case 8:
        this.isRefusing = choice % 2 === 0;
        break;
      case 9:
        this.#erase(window, choice);
        break;
      case 10:
        await this.loadAgain(which % 2);
        break;
      default:
        if (choice % 2 === 0) {
          this.#write(window);
        } else {
          this.#attach(window, choice % 4 === 1);
        }
    }
    await quiet();
    if (choice % 3 > 0) {
      await this.windows[which % 2]?.readMail();
    }
  }
  async loadAgain(which: number, meanwhile = quiet): Promise<LateWindow> {
    const tab = this.#tabs[which] ?? assert.fail();
    this.windows[which]?.leave();
    const stored = new Set([...this.#stored.values()].flatMap(partsOf));
    for (const file of [...this.#attached].filter((one) => !stored.has(one))) {
      this.#typed.delete(file);
    }
    await meanwhile();
    const window = openLateWindow(tab);
    this.windows[which] = window;
    await window.readMail();
    return window;
  }
  #write({ drafts }: LateWindow, start?: Written): void {
    if (start) {
      drafts.begin({ item: start });
    }
    const draft = drafts.now();
    if (draft) {
      this.#count += 1;
      const part = `w${this.#count}`;
      this.#typed.add(part);
      drafts.write(textOf(withText(draft.item, `${textOf(draft.item)} ${part}`.trim())));
    }
  }

  #erase({ drafts }: LateWindow, choice: number): void {
    const { item = comment(0, "") } = drafts.now() ?? {};
    const erase = (words: string): void => {
      for (const part of partsOf(words)) {
        this.#typed.delete(part);
      }
    };
    if (choice % 3 === 2) {
      this.#cleared.clear();
      void drafts.undo();
    } else if (choice % 3 === 1) {
      erase(saidIn(item));
      drafts.deleteDraft();
    } else {
      erase(textOf(item));
      drafts.write("");
    }
  }
  #attach({ drafts }: LateWindow, isReadable: boolean): void {
    if (drafts.now()) {
      this.#count += 1;
      const name = `f${this.#count}`;
      if (isReadable) {
        this.#typed.add(name);
        this.#attached.add(name);
      }
      const content = isReadable ? fileAtOnce : Promise.reject(new Error("It is gone."));
      drafts.attach(id(5000 + this.#count), { name, type: "text/plain", content });
    }
  }

  async readAll(): Promise<void> {
    for (let silent = 0; silent < 6; silent += 1) {
      for (const window of this.windows) {
        await quiet();
        if ((await window.readMail()) > 0) {
          silent = 0;
        }
      }
    }
  }
  async faults(): Promise<readonly string[]> {
    this.isRefusing = false;
    await this.readAll();
    for (let round = 0; round < 40 && this.windows.some(({ drafts }) => drafts.now()); round += 1) {
      for (const { drafts } of this.windows) {
        void drafts.close();
      }
      await this.readAll();
    }
    assert.ok(
      this.windows.every(({ drafts }) => !drafts.now()),
      "every editor can be closed",
    );
    const written = this.windows.flatMap((window) =>
      window.written().flatMap((item) => partsOf(saidIn(item))),
    );
    const there = new Set([...this.#everSent, ...written]);
    const lost = [...this.#typed].filter((part) => !there.has(part));
    return [...this.#faults, ...lost.map((part) => `${part} was lost`)];
  }
}

async function twoWindows(): Promise<{
  readonly windows: TwoWindows;
  readonly here: LateWindow;
  readonly there: LateWindow;
}> {
  const windows = await new TwoWindows().open();
  const [here, there] = windows.windows;
  assert.ok(here && there);
  return { windows, here, there };
}
const wordsIn = ({ drafts }: LateWindow): string | undefined => {
  const draft = drafts.now();
  return draft && textOf(draft.item);
};

test("an editor in which nobody typed follows the other window, and closes when that one sends", async () => {
  const { windows, here, there } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wider") });
  await windows.readAll();
  there.drafts.begin({ item: comment(1, "Wider") });
  here.drafts.write("Wider, please");
  await windows.readAll();
  assert.equal(wordsIn(there), "Wider, please");
  void here.drafts.send();
  await windows.readAll();
  assert.deepEqual([wordsIn(here), wordsIn(there)], [undefined, undefined]);
});

for (const way of ["send", "close"] as const) {
  test(`words from two windows are both kept, and the person sees it, after a ${way}`, async () => {
    const { windows, here, there } = await twoWindows();
    here.drafts.begin({ item: comment(1, "Wide") });
    await windows.readAll();
    there.drafts.begin({ item: comment(1, "Wide") });
    here.drafts.write("Wider");
    there.drafts.write("Narrower");
    void there.drafts[way]();
    await windows.readAll();
    assert.deepEqual(here.written().map(textOf), ["Wider", "Narrower"]);
    assert.equal(wordsIn(there), "Narrower");
    assert.equal(there.drafts.trouble(), word("write.changedElsewhere"));
    assert.deepEqual(there.sent(), []);
    void there.drafts.send();
    await windows.readAll();
    assert.deepEqual(there.sent().map(textOf), ["Narrower"]);
  });
}

test("comments that were refused come back one after the other when a later one is closed", async () => {
  const { windows, here } = await twoWindows();
  windows.isRefused = ({ id: one }) => one !== id(3);
  for (const [number, words] of ["Wide", "Slow", "Blue"].entries()) {
    here.drafts.begin({ item: comment(number + 1, words) });
  }
  await windows.readAll();
  const seen: unknown[] = [];
  for (let closed = 0; closed < 3; closed += 1) {
    void here.drafts.close();
    await windows.readAll();
    seen.push(wordsIn(here));
    assert.equal(here.drafts.trouble(), word("write.notSaved"));
  }
  assert.deepEqual(seen, ["Wide", "Slow", "Wide"]);
});

test("what was refused is still there after the page is loaded again", async () => {
  const { windows, here } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wide") });
  void here.drafts.send();
  await windows.readAll();
  windows.isRefused = () => true;
  here.drafts.begin({ item: comment(1, "Wide") });
  here.drafts.write("Wider");
  here.drafts.begin({ item: comment(2, "Slow") });
  await windows.readAll();
  const again = await windows.loadAgain(0);
  const first = wordsIn(again);
  void again.drafts.close();
  await windows.readAll();
  assert.deepEqual([first, wordsIn(again)], ["Slow", "Wider"]);
});

for (const way of ["discard", "send"] as const) {
  test(`what was kept does not open again after another window did "${way}" while the page was loading`, async () => {
    const { windows, here, there } = await twoWindows();
    here.drafts.begin({ item: comment(1, "Wide") });
    await there.readMail();
    const again = await windows.loadAgain(0, async () => {
      await quiet();
      await there.readMail();
      there.drafts.begin({ item: comment(1, "Wide") });
      void there.drafts[way](id(1));
      await quiet();
      await there.readMail();
    });
    assert.deepEqual([wordsIn(again), again.written()], [undefined, []]);
  });
}

test("words whose sending was not heard of any more do not open again", async () => {
  const { windows, here, there } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wide") });
  void here.drafts.send();
  await windows.readAll();
  assert.equal(there.drafts.resume({ item: comment(1, "Wide") }), undefined);
});

test("a click that another window added without words stays when this one is closed", async () => {
  const { windows, here, there } = await twoWindows();
  const onThing = comment(1, "Wide", { target: [target(31)] });
  here.drafts.begin({ item: onThing });
  await windows.readAll();
  there.drafts.begin({ item: onThing });
  here.drafts.write("");
  void here.drafts.add();
  await windows.readAll();
  void there.drafts.close();
  await windows.readAll();
  const again = await windows.loadAgain(1);
  again.drafts.begin({ item: { ...onThing, body: [] } });
  void again.drafts.close();
  await windows.readAll();
  assert.deepEqual(here.written().map(textOf), [""]);
});

test("words that cannot be deleted stay open, and say so", async () => {
  const { windows, here } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wide") });
  await windows.readAll();
  here.drafts.write("");
  await windows.readAll();
  windows.isRefusing = true;
  void here.drafts.close();
  await windows.readAll();
  assert.equal(here.drafts.trouble(), word("write.notSaved"));
});

test("words that are erased while they are being saved are gone", async () => {
  const { windows, here } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wide") });
  await quiet();
  here.drafts.write("");
  void here.drafts.close();
  await windows.readAll();
  assert.deepEqual([here.drafts.now(), here.written()], [undefined, []]);
});

test("a refused comment that was deleted is gone after the page is loaded again", async () => {
  const { windows, here } = await twoWindows();
  windows.isRefused = () => true;
  here.drafts.begin({ item: comment(1, "Wide") });
  here.drafts.begin({ item: comment(2, "Slow") });
  await windows.readAll();
  void here.drafts.discard(id(1));
  void here.drafts.discard(id(2));
  await windows.readAll();
  const again = await windows.loadAgain(0);
  assert.equal(wordsIn(again), undefined);
});

test("words that were erased are gone, also when the storage refused the empty comment", async () => {
  const { windows, here } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wide") });
  await windows.readAll();
  windows.isRefused = () => true;
  here.drafts.write("");
  await windows.readAll();
  void here.drafts.close();
  await windows.readAll();
  assert.deepEqual(here.written(), []);
});

test("a comment that is only on its way stays closed", async () => {
  const { windows, here } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Wide") });
  void here.drafts.close();
  void here.drafts.close();
  await quiet();
  assert.equal(here.drafts.now(), undefined);
  await windows.readAll();
  assert.deepEqual(here.written().map(textOf), ["Wide"]);
});

test("Send all leaves a comment whose newest words are only here, and sends the others", async () => {
  const { windows, here } = await twoWindows();
  here.drafts.begin({ item: comment(1, "Slow") });
  here.drafts.begin({ item: comment(2, "Wide") });
  await windows.readAll();
  windows.isRefused = () => true;
  here.drafts.write("Wider");
  void here.sendAll();
  await windows.readAll();
  assert.deepEqual(here.sent().map(textOf), ["Slow"]);
  assert.equal(wordsIn(here), "Wider");
});

const turns = fc.array(fc.array(fc.nat(60), { minLength: 3, maxLength: 3 }), {
  maxLength: 25,
  size: "max",
});

const foundOnce: [number[][]][] = [
  [
    [
      [0, 0, 0],
      [3, 1, 28],
      [15, 13, 0],
      [0, 0, 25],
      [45, 21, 0],
      [3, 7, 1],
      [21, 11, 39],
      [33, 0, 0],
    ],
  ],
  [
    [
      [0, 0, 0],
      [0, 44, 0],
      [21, 58, 0],
      [7, 37, 0],
      [3, 53, 0],
      [21, 13, 0],
      [3, 35, 0],
      [13, 28, 0],
    ],
  ],
  [
    [
      [0, 56, 0],
      [0, 0, 0],
      [0, 57, 34],
      [0, 0, 0],
      [0, 57, 44],
    ],
  ],
  [
    [
      [13, 0, 0],
      [0, 56, 0],
      [31, 21, 0],
      [21, 52, 4],
      [15, 30, 0],
      [9, 20, 17],
      [7, 17, 0],
    ],
  ],
  [
    [
      [0, 0, 0],
      [9, 0, 1],
      [21, 13, 0],
      [0, 35, 4],
      [3, 21, 0],
      [3, 0, 0],
      [3, 13, 0],
    ],
  ],
  [
    [
      [0, 0, 0],
      [0, 9, 0],
      [0, 56, 0],
      [0, 52, 1],
      [0, 35, 0],
    ],
  ],
  [
    [
      [9, 0, 0],
      [13, 54, 0],
      [31, 34, 0],
      [31, 1, 0],
      [33, 35, 0],
      [3, 34, 0],
    ],
  ],
  [
    [
      [9, 0, 0],
      [3, 0, 0],
      [0, 0, 1],
      [0, 42, 0],
      [0, 55, 0],
      [31, 34, 0],
    ],
  ],
  [
    [
      [3, 0, 0],
      [31, 16, 0],
      [15, 34, 0],
      [3, 42, 0],
      [0, 31, 0],
      [7, 34, 0],
    ],
  ],
  [
    [
      [0, 0, 0],
      [0, 23, 0],
      [0, 1, 1],
      [7, 0, 0],
      [45, 30, 1],
      [0, 55, 0],
      [0, 46, 0],
    ],
  ],
  [
    [
      [0, 0, 0],
      [21, 1, 28],
      [45, 13, 0],
      [0, 35, 10],
      [9, 21, 0],
      [3, 0, 0],
      [3, 13, 0],
    ],
  ],
  [
    [
      [21, 0, 0],
      [0, 46, 0],
      [0, 13, 0],
      [0, 5, 0],
      [0, 47, 46],
      [0, 18, 0],
      [0, 13, 3],
      [0, 46, 0],
    ],
  ],
  [
    [
      [33, 0, 0],
      [3, 57, 0],
      [0, 1, 28],
      [0, 42, 0],
      [9, 53, 4],
      [1, 0, 0],
      [0, 7, 0],
      [13, 1, 9],
      [7, 58, 0],
    ],
  ],
  [
    [
      [33, 0, 0],
      [0, 1, 4],
      [0, 13, 0],
      [7, 45, 0],
      [21, 29, 1],
      [0, 35, 0],
      [0, 0, 1],
      [0, 37, 32],
      [0, 11, 0],
    ],
  ],
];

test("whatever two windows do at once, no words are lost, written over or brought back", async () => {
  await fc.assert(
    fc.asyncProperty(turns, async (all) => {
      const windows = await new TwoWindows().open();
      for (const turn of all) {
        await windows.turn(turn);
      }
      assert.deepEqual(await windows.faults(), []);
    }),
    { seed: 7, numRuns: 2000, examples: foundOnce },
  );
});
