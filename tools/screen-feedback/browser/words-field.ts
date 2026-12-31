import { isEnterToSend } from "@melodic-software/design-system";
import { openWritingBox, type WritingBox } from "@melodic-software/message-composer";

import type { Comment } from "../core/generated/feedback-log.ts";
import { limits } from "../core/limits.ts";
import { withWords, wordsOf } from "../core/words.ts";
import type { Desk, Draft } from "./slice.ts";

interface Given {
  readonly name: string;
  readonly hint?: string;
  readonly takes: (draft: Draft) => boolean;
  readonly start?: () => Comment;
}
export interface WordsField {
  readonly box: WritingBox;
  show(): void;
  send(): Promise<void>;
}

/** Enter keeps or sends, Ctrl+Enter sends, Shift+Enter begins a line, Escape closes. */
export function wordsField({ screen, session, drafts, settings }: Desk, given: Given): WordsField {
  const { name, hint, takes, start } = given;
  let shown: string | undefined;
  let inField = "";
  let trouble = "";
  const mine = (): Draft | undefined => {
    const draft = drafts.now();
    return draft && takes(draft) ? draft : undefined;
  };
  function begin(words: string): void {
    if (start && !mine()) {
      drafts.begin({ item: withWords(start(), words) });
    }
  }
  const box = openWritingBox({
    screen,
    name,
    ...(hint && { hint }),
    letters: limits.letters,
    draft: {
      read: () => "",
      keep(words) {
        inField = words;
        if (mine()) {
          drafts.write(words);
        } else if (words !== "") {
          begin(words);
        }
      },
    },
  });
  const { field } = box;
  async function send(): Promise<void> {
    box.tell((await drafts.send()) ?? trouble);
  }
  async function sendAtOnce(): Promise<void> {
    await send();
    if (!drafts.now()) {
      // Why: a game stands still as long as the tool is active.
      session.useTool(undefined);
    }
  }
  function enter(isToSend: boolean): void {
    if (isToSend) {
      void send();
    } else if (settings().enter === "send" && !box.isEmpty) {
      void sendAtOnce();
    } else if (!box.isEmpty) {
      // Why: words that are dictated can come after the key.
      void drafts.close();
    }
  }
  field.addEventListener("focus", () => begin(""));
  field.addEventListener("keydown", (event) => {
    if (isEnterToSend(event)) {
      event.preventDefault();
      enter(event.ctrlKey || event.metaKey);
    } else if (event.key === "Escape" && !event.isComposing && mine()) {
      event.stopPropagation();
      void drafts.close();
    }
  });
  function fill(draft: Draft | undefined): void {
    inField = draft ? wordsOf(draft.item) : "";
    if (field.value !== inField) {
      box.put({ words: inField, pictures: [] });
    }
  }
  return {
    box,
    send,
    show() {
      const draft = mine();
      const next = draft && JSON.stringify([draft.item.id, draft.item.target.length]);
      if (next !== shown) {
        shown = next;
        fill(draft);
        if (draft) {
          box.focus();
        }
      } else if (draft && wordsOf(draft.item) !== inField) {
        fill(draft);
      }
      const now = draft ? drafts.trouble() : "";
      if (now !== trouble) {
        trouble = now;
        box.tell(trouble);
      }
    },
  };
}
