import {
  hasMark,
  isWorthKeeping,
  joinedBy,
  saysSomething,
  withMark,
  withoutLastMark,
} from "../../core/compose.ts";
import type { FrameMark, MovedMark, Where } from "../../core/contracts.ts";
import {
  attachmentsOf,
  filesOf,
  type NoPicture,
  newAttachment,
  withAttachment,
  withMissing,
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
  hearKept(): void;
  mark(made: FrameMark): void;
  moved(moved: MovedMark): boolean;
  adopt(left: LeftBehind): void;
  pending(id: string): Promise<Blob> | undefined;
  bringBack(): void;
  leftBehind(): LeftBehind;
}

export function openDrafts(given: Given): OwnDrafts {
  const { session, pictures, kept, isLost, explain, changed } = given;
  const unsaved = new Map<string, Comment | Reply>();
  const unstored = new Map<string, UnstoredFile>();
  const filesWhenSaved = new WeakMap<Comment | Reply, number>();
  let draft: Draft | undefined;
  let lastClosed: Draft | undefined;
  let saving: Promise<void> | undefined;
  let savingWords: Promise<void> | undefined;
  let hasFailed = false;
  let waitsFor: "mark" | "area" | undefined;
  const lastWhere = new Map<string, Where>();
  let lastKept: Comment | Reply | undefined;

  function set(next: Draft | undefined): void {
    if (next?.item.id !== draft?.item.id) {
      waitsFor = undefined;
      lastKept = next && kept(next.item.id);
    }
    draft = next;
    dropUnnamed();
    tellWriting();
    changed();
  }
  function tellWriting(): void {
    session.setWriting(draft && { item: asStoredNow(draft.item) });
  }
  const items = (): (Comment | Reply)[] => [...unsaved.values(), ...(draft ? [draft.item] : [])];
  function dropUnnamed(): void {
    const named = new Set(items().flatMap(filesOf));
    for (const id of [...unstored.keys()].filter((one) => !named.has(one))) {
      unstored.delete(id);
    }
  }

  const asStoredNow = <One extends Comment | Reply>(item: One): One =>
    withMissing(item, unstored, "unfinished");
  async function saveWords(item: Comment | Reply): Promise<void> {
    const saved = asStoredNow(item);
    await session.keep(saved);
    filesWhenSaved.set(item, filesOf(saved).length);
    if (saved === item && unsaved.get(item.id) === item) {
      unsaved.delete(item.id);
    }
  }
  async function saveFile(id: string, { name, content }: UnstoredFile): Promise<void> {
    let why: unknown;
    const file = await readable(content).catch((error: unknown) => {
      why = error;
    });
    const isStored = file
      ? await session.keepFile(id, { name, content: file }).then(() => true, isRefused)
      : false;
    if (!isStored) {
      leaveOut(id, why);
      return;
    }
    unstored.delete(id);
    tellWriting();
  }
  function leaveOut(id: string, why: unknown): void {
    unstored.delete(id);
    const gone = { has: (one: string) => one === id };
    const noPicture = reasonIn(why);
    const without = <One extends Comment | Reply>(item: One): One =>
      withMissing(item, gone, noPicture);
    for (const item of unsaved.values()) {
      unsaved.set(item.id, without(item));
    }
    if (draft) {
      set({ ...draft, item: without(draft.item) });
    }
  }
  async function saveAllWords(): Promise<void> {
    for (let item = nextWords(); item; item = nextWords()) {
      await saveWords(item);
    }
  }
  const nextWords = (): Comment | Reply | undefined =>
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
  function beginSnapshot(...about: Parameters<Pictures["begin"]>): Snapshot {
    const { snapshot, files } = pictures.begin(...about);
    for (const [id, file] of files) {
      unstored.set(id, file);
    }
    return snapshot;
  }

  async function leave(last: Draft): Promise<boolean> {
    const { item } = last;
    lastClosed = last;
    const isEmptied = !isWorthKeeping(item);
    if (isEmptied) {
      unsaved.delete(item.id);
      dropUnnamed();
    }
    await saving;
    if (isEmptied && kept(item.id)) {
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
    if (isLost() && unsaved.has(last.item.id) && isWorthKeeping(last.item)) {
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
      if (isLost() && (unsaved.size > 0 || isAttaching)) {
        return word("write.notConnected");
      }
      if (hasFailed && unsaved.size > 0) {
        return word("write.notKept");
      }
      const missing = draft?.item["sf:missing"] ?? [];
      return [
        ...(missing.length > 0 ? [word("write.missing", { names: missing.join(", ") })] : []),
        ...(isAttaching ? [word("write.keepsFile")] : []),
      ].join(" ");
    },
    hearKept() {
      const now = draft && kept(draft.item.id);
      if (!draft || !now || now === lastKept) {
        return;
      }
      const isUntouched =
        lastKept !== undefined && !unsaved.has(now.id) && isSameButForTime(draft.item, lastKept);
      lastKept = now;
      if (isUntouched && !isSameButForTime(draft.item, now)) {
        set({ ...draft, item: now });
      }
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
    revise(item) {
      if (draft?.item.id === item.id) {
        change({ ...draft, item });
      }
    },
    attach(id, { type, ...file }) {
      if (draft) {
        unstored.set(id, file);
        Promise.resolve(file.content).catch((why: unknown) => leaveOut(id, why));
        change({
          ...draft,
          item: withAttachment(draft.item, newAttachment(id, { ...file, type })),
        });
      }
    },
    pending(id) {
      const file = unstored.get(id);
      return file && Promise.resolve(file.content);
    },
    detach(id) {
      if (draft) {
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
      if (!hasMark(item) && !isWorthKeeping(item)) {
        draft = { ...draft, item };
        void close();
        return;
      }
      change({ item, ...(last && { target: last.id }), ...(where && { where }) });
    },
    mark({ mark, gesture, box, arrow, ...drawn }) {
      const where = { box, ...(arrow && { arrow }) };
      lastWhere.set(mark.target.id, where);
      const editing = draft?.item.motivation === "commenting" ? draft.item : undefined;
      const how = { isJoining: gesture.isJoining || waitsFor === "mark" };
      const state = beginSnapshot(joinedBy(editing, how), { mark, ...drawn });
      const comment = withMark(editing, { ...mark, target: { ...mark.target, state } }, how);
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
      if (draft?.item.id === item.id && !unsaved.has(item.id) && !kept(item.id)) {
        set(undefined);
      }
      return undefined;
    },
    latest: <One extends Comment | Reply>(item: One) => (unsaved.get(item.id) as One) ?? item,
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

async function readable(content: UnstoredFile["content"]): Promise<Blob> {
  const file = await content;
  await file.slice(0, 1).arrayBuffer();
  return file;
}
const reasonsOfCamera: readonly NoPicture[] = [
  "private",
  "late-waiting",
  "late-finding",
  "late-hiding",
  "late-capturing",
  "late-showing",
];
const reasonIn = (why: unknown): NoPicture =>
  reasonsOfCamera.find((one) => why instanceof Refused && why.about === one) ?? "failed";
const isSameButForTime = (one: Comment | Reply, other: Comment | Reply): boolean =>
  JSON.stringify({ ...one, modified: undefined }) ===
  JSON.stringify({ ...other, modified: undefined });
function isRefused(error: unknown): false {
  if (error instanceof Refused) {
    return false;
  }
  throw error;
}
