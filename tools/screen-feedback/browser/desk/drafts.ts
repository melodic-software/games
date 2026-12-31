import {
  hasMark,
  isWorthKeeping,
  isWorthSending,
  withMark,
  withoutLastMark,
} from "../../core/compose.ts";
import type { FrameMark, MovedMark, Where } from "../../core/contracts.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { DocumentSession, LeftBehind } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import type { Draft, Drafts } from "../slice.ts";
import { word } from "../strings.ts";

interface Given {
  readonly session: DocumentSession;
  readonly kept: (id: string) => Comment | Reply | undefined;
  readonly sent: (item: Comment | Reply) => Comment | Reply | undefined;
  readonly isLost: () => boolean;
  readonly explain: (error: unknown) => string;
  readonly changed: () => void;
}
interface OwnDrafts extends Drafts {
  mark(made: FrameMark): void;
  moved(moved: MovedMark): boolean;
  isWanted(item: Comment | Reply): boolean;
  adopt(item: Comment | Reply): void;
  bringBack(): void;
  leftBehind(): LeftBehind;
}

export function openDrafts({ session, kept, sent, isLost, explain, changed }: Given): OwnDrafts {
  const unsaved = new Map<string, Comment | Reply>();
  let draft: Draft | undefined;
  let lastClosed: Draft | undefined;
  let saving: Promise<void> | undefined;
  let failed: ReadonlySet<string> = new Set();
  let isJoiningNext = false;
  const lastWhere = new Map<string, Where>();
  const added = new Set<string>();

  const isWanted = (item: Comment | Reply): boolean =>
    isWorthKeeping(item) || (added.has(item.id) && isWorthSending(item));
  function set(next: Draft | undefined): void {
    isJoiningNext &&= next?.item.id === draft?.item.id;
    draft = next;
    session.setWriting(next && { item: next.item });
    changed();
  }

  // Why: what cannot be kept must not hold up the others. It is tried again with the next words, and when its field is left.
  async function saveAll(): Promise<void> {
    const refused = new Set<Comment | Reply>();
    const next = (): Comment | Reply | undefined =>
      [...unsaved.values()].find((item) => !refused.has(item));
    for (let item = next(); item; item = next()) {
      try {
        await session.keep(item);
        if (unsaved.get(item.id) === item) {
          unsaved.delete(item.id);
        }
      } catch {
        refused.add(item);
      }
    }
    failed = new Set(unsaved.keys());
    saving = undefined;
    bringBack();
  }
  function keep(item: Comment | Reply): void {
    unsaved.set(item.id, item);
    saving ??= saveAll();
  }
  function bringBack(): void {
    const [item] = unsaved.values();
    if (!draft && item) {
      set(lastClosed?.item.id === item.id ? lastClosed : { item });
    } else {
      changed();
    }
  }
  const whatItSays = (item: Comment | Reply | undefined): string | undefined =>
    item && JSON.stringify([item.target, item.body]);
  const isAsSent = (item: Comment | Reply): boolean => whatItSays(sent(item)) === whatItSays(item);
  const isNew = (item: Comment | Reply): boolean => isWanted(item) && !isAsSent(item);

  async function leave(last: Draft): Promise<boolean> {
    const { item } = last;
    lastClosed = last;
    if (!isNew(item)) {
      unsaved.delete(item.id);
    } else if (unsaved.has(item.id) || !kept(item.id)) {
      // Why: another window can have deleted it, and here it can still be read.
      keep(item);
    }
    await saving;
    if (!isNew(item) && kept(item.id)) {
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
    if (isLost() && unsaved.has(last.item.id) && isWanted(last.item)) {
      return false;
    }
    set(undefined);
    return leave(last);
  }

  return {
    now: () => draft,
    trouble() {
      if (unsaved.size > 0 && isLost()) {
        return word("write.notConnected");
      }
      return draft && failed.has(draft.item.id) ? word("write.notKept") : "";
    },
    begin(next) {
      const { item } = next;
      if (draft?.item.id !== item.id) {
        void close();
        set(next);
        const stored = kept(item.id);
        if (stored && !isWorthKeeping(stored)) {
          // Why: it was added without words, and whoever only looks at it takes nothing back.
          added.add(item.id);
        }
        if (isNew(item) && (!stored || wordsOf(stored) !== wordsOf(item))) {
          keep(item);
        }
      }
    },
    write(words) {
      if (!draft || words === wordsOf(draft.item)) {
        return;
      }
      const item = withWords(draft.item, words);
      set({ ...draft, item });
      if (words.trim() !== "" || kept(item.id)) {
        keep(item);
      }
    },
    joinNext(isWanted) {
      isJoiningNext = isWanted;
      changed();
    },
    isWaitingForMark: () => draft !== undefined && isJoiningNext,
    undoMark() {
      if (draft?.item.motivation !== "commenting" || !hasMark(draft.item)) {
        return;
      }
      const item = withoutLastMark(draft.item);
      const last = item.target.at(-1);
      const where = last && lastWhere.get(last.id);
      if (!hasMark(item) && !isWanted(item)) {
        set(undefined);
        void leave({ item });
        return;
      }
      set({ item, ...(last && { target: last.id }), ...(where && { where }) });
      if (isWanted(item) || kept(item.id)) {
        keep(item);
      }
    },
    mark({ mark, gesture, box, arrow }) {
      const where = { box, ...(arrow && { arrow }) };
      lastWhere.set(mark.target.id, where);
      const editing = draft?.item.motivation === "commenting" ? draft.item : undefined;
      const comment = withMark(editing, mark, {
        isJoining: gesture.isJoining || isJoiningNext,
      });
      const last = draft;
      isJoiningNext = false;
      set({ item: comment, target: mark.target.id, where });
      if (last && last.item.id !== comment.id) {
        void leave(last);
      }
      if (isWanted(comment)) {
        keep(comment);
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
    add() {
      if (draft) {
        added.add(draft.item.id);
      }
      return close();
    },
    isWanted,
    async areKept() {
      await saving;
      return unsaved.size === 0;
    },
    async send() {
      const last = draft;
      if (!last || isAsSent(last.item)) {
        await close();
        return undefined;
      }
      keep(last.item);
      await saving;
      if (unsaved.has(last.item.id)) {
        return undefined;
      }
      try {
        await session.send([last.item.id]);
      } catch (error) {
        return explain(error);
      }
      if (draft?.item.id === last.item.id) {
        set(undefined);
      }
      return undefined;
    },
    adopt: keep,
    bringBack,
    leftBehind: () => ({
      unsaved: [...unsaved.values()],
      ...(draft && { writing: { item: draft.item } }),
    }),
  };
}
