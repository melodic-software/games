import { isEnterToSend } from "@melodic-software/design-system";
import { openWritingBox, type WritingBox } from "@melodic-software/message-composer";

import { newId } from "../core/annotation.ts";
import { attachmentsOf } from "../core/files.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { limits } from "../core/limits.ts";
import { withWords, wordsOf } from "../core/words.ts";
import { pictureKeys } from "./picture-keys.ts";
import type { Desk, Draft } from "./slice.ts";
import { word } from "./strings.ts";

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

// Why: a picture that was drawn anew has lost its name.
const named = (one: Blob): File =>
  one instanceof File ? one : new File([one], one.type.replace("/", "."), { type: one.type });

/** Enter keeps or sends, Ctrl+Enter sends, Shift+Enter begins a line, Escape closes. */
export function wordsField(desk: Desk, given: Given): WordsField {
  const { screen, session, drafts, files, settings } = desk;
  const { name, hint, takes, start } = given;
  let inBox = new Map<string, Blob>();
  let shown: string | undefined;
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
  const picture = pictureKeys(desk, {
    began: () => begin(""),
    failed: () => box.tell(word("picture.failed")),
  });
  const box = openWritingBox({
    screen,
    name,
    ...(hint && { hint }),
    letters: limits.letters,
    pictures: desk.fileLimits,
    // Why: two boxes stand in one root, and a file is for the one with the cursor.
    pasteOn: "box",
    beside: [picture.openKey],
    changed: takeFiles,
    draft: {
      read: () => "",
      keep(words) {
        if (mine()) {
          drafts.write(words);
        } else if (words !== "") {
          begin(words);
        }
      },
    },
  });
  const { field } = box;
  box.node.append(picture.ways);
  function takeFiles(): void {
    const now = new Set(box.pictures);
    const known = new Set(inBox.values());
    for (const [id] of [...inBox].filter(([, file]) => !now.has(file))) {
      inBox.delete(id);
      drafts.detach(id);
    }
    for (const one of [...now].filter((other) => !known.has(other))) {
      const id = newId();
      const file = named(one);
      inBox.set(id, one);
      files.remember(id, file);
      begin("");
      drafts.attach(id, file);
    }
  }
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
    const words = draft ? wordsOf(draft.item) : "";
    const isOther = field.value !== words;
    inBox = new Map(
      (draft ? attachmentsOf(draft.item) : []).map((one) => [one.id, files.get(one, refill)]),
    );
    const pictures = [...inBox.values()];
    if (
      isOther ||
      pictures.length !== box.pictures.length ||
      pictures.some((one, at) => one !== box.pictures[at])
    ) {
      box.put({ words, pictures });
    }
  }
  function refill(): void {
    fill(mine());
  }
  return {
    box,
    send,
    show() {
      const draft = mine();
      const ids = draft && attachmentsOf(draft.item).map(({ id }) => id);
      const next = draft && JSON.stringify([draft.item.id, draft.item.target.length, ids]);
      if (next !== shown) {
        shown = next;
        fill(draft);
        if (draft && !drafts.waitsFor()) {
          box.focus();
        }
      }
      picture.show(draft);
      const now = draft ? drafts.trouble() : "";
      if (now !== trouble) {
        trouble = now;
        box.tell(trouble);
      }
    },
  };
}
