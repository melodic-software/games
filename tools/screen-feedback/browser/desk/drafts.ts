import { hasMark, saysSomething, withMark, withoutLastMark } from "../../core/compose.ts";
import type { FrameMark, MovedMark, Where } from "../../core/contracts.ts";
import {
  attachmentsOf,
  filesOf,
  newAttachment,
  withAttachment,
  withoutFiles,
} from "../../core/files.ts";
import type { Comment, Reply, Snapshot } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import type { DocumentSession, LeftBehind, UnstoredFile } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import type { Draft, Drafts } from "../slice.ts";
import { word } from "../strings.ts";
import type { Pictures } from "./pictures.ts";

interface Given {
  readonly session: DocumentSession;
  readonly pictures: Pictures;
  readonly kept: (id: string) => Comment | Reply | undefined;
  readonly isLost: () => boolean;
  readonly explain: (error: unknown) => string;
  readonly changed: () => void;
}
interface OwnDrafts extends Drafts {
  mark(made: FrameMark): void;
  moved(moved: MovedMark): boolean;
  adopt(left: LeftBehind): void;
  latest(item: Comment | Reply): Comment | Reply;
  bringBack(): void;
  leftBehind(): LeftBehind;
}

export function openDrafts(given: Given): OwnDrafts {
  const { session, pictures, kept, isLost, explain, changed } = given;
  const unsaved = new Map<string, Comment | Reply>();
  const unstored = new Map<string, UnstoredFile>();
  // Why: a large file or a picture takes a while, and the words must not wait for it.
  const filesWhenSaved = new WeakMap<Comment | Reply, number>();
  let unreadable = "";
  let draft: Draft | undefined;
  let lastClosed: Draft | undefined;
  let saving: Promise<void> | undefined;
  let savingWords: Promise<void> | undefined;
  let hasFailed = false;
  let waitsFor: "mark" | "area" | undefined;
  const lastWhere = new Map<string, Where>();

  function set(next: Draft | undefined): void {
    if (next?.item.id !== draft?.item.id) {
      waitsFor = undefined;
      unreadable = "";
    }
    draft = next;
    dropUnnamed();
    tellWriting();
    changed();
  }
  function tellWriting(): void {
    session.setWriting(draft && { item: withoutFiles(draft.item, unstored) });
  }
  const items = (): (Comment | Reply)[] => [...unsaved.values(), ...(draft ? [draft.item] : [])];
  function dropUnnamed(): void {
    const named = new Set(items().flatMap(filesOf));
    for (const id of [...unstored.keys()].filter((one) => !named.has(one))) {
      unstored.delete(id);
    }
  }

  async function saveWords(item: Comment | Reply): Promise<void> {
    const saved = withoutFiles(item, unstored);
    await session.keep(saved);
    filesWhenSaved.set(item, filesOf(saved).length);
    if (saved === item && unsaved.get(item.id) === item) {
      unsaved.delete(item.id);
    }
  }
  async function saveFile(id: string, { name, content }: UnstoredFile): Promise<void> {
    const file = await readable(content);
    const isStored = file
      ? await session.keepFile(id, { name, content: file }).then(() => true, isRefused)
      : false;
    if (!isStored) {
      leaveOut(id, name);
      return;
    }
    unstored.delete(id);
    tellWriting();
  }
  function leaveOut(id: string, name: string): void {
    unstored.delete(id);
    const gone = { has: (one: string) => one === id };
    if (items().some((item) => attachmentsOf(item).some((one) => one.id === id))) {
      unreadable = word("write.unreadable", { name });
    }
    for (const item of unsaved.values()) {
      unsaved.set(item.id, withoutFiles(item, gone));
    }
    if (draft) {
      set({ ...draft, item: withoutFiles(draft.item, gone) });
    }
  }
  async function saveAllWords(): Promise<void> {
    for (let item = nextWords(); item; item = nextWords()) {
      await saveWords(item);
    }
  }
  const nextWords = (): Comment | Reply | undefined =>
    // Why: a file can arrive while the words are being saved without it.
    [...unsaved.values()].find(
      (one) => filesWhenSaved.get(one) !== filesOf(withoutFiles(one, unstored)).length,
    );
  function savesWords(): Promise<void> {
    savingWords ??= saveAllWords().finally(() => {
      savingWords = undefined;
    });
    return savingWords;
  }
  async function saveAll(): Promise<void> {
    try {
      await savesWords();
      for (let [file] = unstored; file; [file] = unstored) {
        await saveFile(...file);
        await savesWords();
      }
      hasFailed = false;
      changed();
    } catch {
      hasFailed = true;
      bringBack();
    } finally {
      saving = undefined;
    }
  }
  function save(): void {
    // Why: whoever waits for all of it hears when this fails.
    savesWords().catch(() => undefined);
    saving ??= saveAll();
  }
  function keep(item: Comment | Reply): void {
    unsaved.set(item.id, item);
    filesWhenSaved.delete(item);
    save();
  }
  function bringBack(): void {
    if (!draft && lastClosed && unsaved.has(lastClosed.item.id)) {
      set(lastClosed);
    } else {
      changed();
    }
  }
  function change(next: Draft): void {
    let { item } = next;
    if (item.motivation === "commenting" && !hasMark(item) && saysSomething(item)) {
      const [target] = item.target;
      if (target.state === undefined) {
        item = { ...item, target: [{ ...target, state: beginSnapshot() }] };
      }
    }
    set({ ...next, item });
    if (saysSomething(item) || kept(item.id)) {
      keep(item);
    }
  }
  function beginSnapshot(mark?: Parameters<Pictures["begin"]>[0]): Snapshot {
    const { snapshot, files } = pictures.begin(mark);
    for (const [id, file] of files) {
      unstored.set(id, file);
    }
    return snapshot;
  }

  async function leave(last: Draft): Promise<boolean> {
    const { item } = last;
    lastClosed = last;
    if (!saysSomething(item)) {
      unsaved.delete(item.id);
      dropUnnamed();
    }
    await saving;
    if (!saysSomething(item) && kept(item.id)) {
      await session.drop(item.id);
    }
    return !unsaved.has(item.id);
  }
  async function close(): Promise<boolean> {
    const last = draft;
    if (!last) {
      await saving;
      return unsaved.size === 0;
    }
    if (isLost() && unsaved.has(last.item.id) && saysSomething(last.item)) {
      return false;
    }
    set(undefined);
    return leave(last);
  }

  return {
    now: () => draft,
    trouble() {
      const isAttaching = (draft ? attachmentsOf(draft.item) : []).some(({ id }) =>
        unstored.has(id),
      );
      if (unsaved.size === 0 && !isAttaching) {
        return unreadable;
      }
      if (isLost()) {
        return word("write.notConnected");
      }
      if (hasFailed) {
        return word("write.notKept");
      }
      return isAttaching ? word("write.keepsFile") : unreadable;
    },
    begin(next) {
      const { item } = next;
      if (draft?.item.id !== item.id) {
        void close();
        set(next);
        const stored = kept(item.id);
        if (saysSomething(item) && (!stored || wordsOf(stored) !== wordsOf(item))) {
          keep(item);
        }
      }
    },
    write(words) {
      if (!draft || words === wordsOf(draft.item)) {
        return;
      }
      change({ ...draft, item: withWords(draft.item, words) });
    },
    attach(id, file) {
      if (draft) {
        unreadable = "";
        unstored.set(id, { name: file.name, content: file });
        change({ ...draft, item: withAttachment(draft.item, newAttachment(id, file)) });
      }
    },
    detach(id) {
      if (draft) {
        unreadable = "";
        change({ ...draft, item: withoutFiles(draft.item, { has: (one) => one === id }) });
      }
    },
    waitFor(what) {
      waitsFor = what;
      changed();
    },
    waitsFor: () => (draft ? waitsFor : undefined),
    undoMark() {
      if (draft?.item.motivation !== "commenting" || !hasMark(draft.item)) {
        return;
      }
      const item = withoutLastMark(draft.item);
      const last = item.target.at(-1);
      const where = last && lastWhere.get(last.id);
      if (!hasMark(item) && !saysSomething(item)) {
        void close();
        return;
      }
      change({ item, ...(last && { target: last.id }), ...(where && { where }) });
    },
    mark({ mark, gesture, box, arrow, ...drawn }) {
      const where = { box, ...(arrow && { arrow }) };
      lastWhere.set(mark.target.id, where);
      const editing = draft?.item.motivation === "commenting" ? draft.item : undefined;
      const target = { ...mark.target, state: beginSnapshot({ mark, ...drawn }) };
      const comment = withMark(
        editing,
        { ...mark, target },
        { isJoining: gesture.isJoining || waitsFor === "mark" },
      );
      const last = draft;
      waitsFor = undefined;
      change({ item: comment, target: mark.target.id, where });
      save();
      if (last && last.item.id !== comment.id) {
        void leave(last);
      }
    },
    moved({ target, ...where }) {
      lastWhere.set(target, where);
      if (draft?.target !== target) {
        return false;
      }
      draft = { ...draft, where };
      return true;
    },
    close,
    async send() {
      const last = draft;
      if (!last) {
        return undefined;
      }
      const { item } = last;
      keep(item);
      if (isLost()) {
        return undefined;
      }
      // Why: the next words can come before these have arrived.
      lastClosed = last;
      set(undefined);
      await saving;
      if (unsaved.has(item.id)) {
        return undefined;
      }
      try {
        await session.send([item.id]);
      } catch (error) {
        if (!draft) {
          set({ ...last, item: kept(item.id) ?? item });
        }
        return explain(error);
      }
      return undefined;
    },
    latest: (item) => unsaved.get(item.id) ?? item,
    adopt(left) {
      for (const [id, file] of left.unstored) {
        unstored.set(id, file);
      }
      for (const item of left.unsaved) {
        keep(item);
      }
    },
    bringBack,
    leftBehind: () => ({
      unsaved: [...unsaved.values()],
      unstored,
      ...(draft && { writing: { item: draft.item } }),
    }),
  };
}

// Why: a folder can be dropped too, a file can be gone, and a picture can fail. Only reading it tells.
async function readable(content: UnstoredFile["content"]): Promise<Blob | undefined> {
  try {
    const file = await content;
    await file.slice(0, 1).arrayBuffer();
    return file;
  } catch {
    return undefined;
  }
}
function isRefused(error: unknown): false {
  if (error instanceof Refused) {
    return false;
  }
  throw error;
}
