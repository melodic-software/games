import { withMark } from "../../core/compose.ts";
import type { Box, FrameMark } from "../../core/contracts.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { withWords, wordsOf } from "../../core/words.ts";
import { wordsForPerson } from "../refused-words.ts";
import type { Draft, Drafts } from "../slice.ts";

interface Given {
  readonly session: DocumentSession;
  readonly isKept: (id: string) => boolean;
  readonly changed: () => void;
  readonly notKept: () => void;
}

export function openDrafts({ session, isKept, changed, notKept }: Given) {
  let draft: Draft | undefined;
  let open: AbortController | undefined;
  const waiting = new Map<string, Comment | Reply>();
  let saving: Promise<void> | undefined;

  function set(next: Draft | undefined): void {
    draft = next;
    if (next && !open) {
      open = new AbortController();
      session.openEditor(open.signal);
    } else if (!next) {
      open?.abort();
      open = undefined;
    }
    changed();
  }

  async function saveAll(): Promise<void> {
    for (const [id, item] of waiting) {
      waiting.delete(id);
      await session.keep(item);
    }
  }
  function keep(item: Comment | Reply): void {
    waiting.set(item.id, item);
    saving ??= saveAll()
      .catch(notKept)
      .finally(() => {
        saving = undefined;
      });
  }
  const saysSomething = ({ item }: Draft): boolean => wordsOf(item).trim() !== "";

  async function leave(last: Draft): Promise<void> {
    const isEmpty = !saysSomething(last);
    if (isEmpty) {
      waiting.delete(last.item.id);
    }
    await saving;
    if (isEmpty && isKept(last.item.id)) {
      await session.drop(last.item.id);
    }
  }
  async function close(): Promise<void> {
    const last = draft;
    if (last) {
      set(undefined);
      await leave(last);
    }
  }

  const drafts: Drafts & { mark(made: FrameMark): void } = {
    now: () => draft,
    begin(item, box) {
      if (draft?.item.id !== item.id) {
        void close();
        set({ item, isOneClick: false, ...(box && { box }) });
        if (wordsOf(item).trim() !== "" && !isKept(item.id)) {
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
      if (words.trim() !== "" || isKept(item.id)) {
        keep(item);
      }
    },
    mark({ mark, gesture, box }: FrameMark) {
      const editing =
        draft?.item.motivation === "commenting" ? { ...draft, comment: draft.item } : undefined;
      const { comment, isOneClick } = withMark(editing, mark, gesture);
      const last = draft;
      set({ item: comment, isOneClick, box: box satisfies Box });
      if (last && last.item.id !== comment.id) {
        void leave(last);
      }
      if (wordsOf(comment).trim() !== "") {
        keep(comment);
      }
    },
    close,
    async send() {
      const last = draft;
      if (!last) {
        return undefined;
      }
      keep(last.item);
      try {
        await saving;
        await session.send([last.item.id]);
      } catch (error) {
        return wordsForPerson(error);
      }
      if (draft?.item.id === last.item.id) {
        set(undefined);
      }
      return undefined;
    },
  };
  return drafts;
}
