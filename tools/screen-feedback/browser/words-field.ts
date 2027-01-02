import { isEnterToSend } from "@melodic-software/design-system";
import { openWritingBox, type WritingBox } from "@melodic-software/message-composer";

import { newIdAlsoOnPlainHttp } from "../core/annotation.ts";
import { saysSomething } from "../core/compose.ts";
import { attachmentsOf } from "../core/files.ts";
import { limits } from "../core/limits.ts";
import { textOf } from "../core/text.ts";
import { pictureKey } from "./picture-key.ts";
import type { Desk, Draft } from "./slice.ts";

export interface WordsField {
  readonly box: WritingBox;
  show(): void;
  send(): Promise<void>;
  enter(isToSend: boolean): void;
}

const named = (one: Blob): File =>
  one instanceof File ? one : new File([one], one.type.replace("/", "."), { type: one.type });

export function wordsField(desk: Desk<"useTool">, name: string): WordsField {
  const { screen, session, drafts, files, settings, hasReceiver } = desk;
  let inBox = new Map<string, Blob>();
  let shown: string | undefined;
  let inField = "";
  let trouble = "";
  const picture = pictureKey(desk, (why) => box.tell(why));
  const box = openWritingBox({
    screen,
    name,
    letters: limits.letters,
    pictures: desk.fileLimits,
    pasteOn: "box",
    openPicture(_, at) {
      desk.viewFiles(attachmentsOf(drafts.now()?.item ?? { body: [] }), at);
    },
    beside: [picture.key],
    changed: takeFiles,
    draft: {
      read: () => "",
      keep(words) {
        inField = words;
        if (drafts.now()) {
          drafts.write(words);
        }
      },
    },
  });
  const { field } = box;
  function takeFiles(): void {
    const now = new Set(box.pictures);
    const known = new Set(inBox.values());
    for (const [id] of [...inBox].filter(([, file]) => !now.has(file))) {
      inBox.delete(id);
      drafts.detach(id);
    }
    for (const one of [...now].filter((other) => !known.has(other))) {
      const id = newIdAlsoOnPlainHttp();
      const file = named(one);
      inBox.set(id, one);
      files.remember(id, file);
      drafts.attach(id, { name: file.name, type: file.type, content: file });
    }
  }
  async function send(): Promise<void> {
    if (hasReceiver) {
      box.tell((await drafts.send()) ?? "");
    } else {
      await drafts.close();
    }
  }
  async function sendAtOnce(): Promise<void> {
    await send();
    if (!drafts.now()) {
      session.useTool(undefined);
    }
  }
  function enter(isToSend: boolean): void {
    const { item } = drafts.now() ?? {};
    const isSaid = !box.isEmpty || (item !== undefined && saysSomething(item));
    if (isToSend) {
      void send();
    } else if (settings().enter === "send" && isSaid) {
      void sendAtOnce();
    } else if (isSaid) {
      void drafts.close();
    }
  }
  field.addEventListener("keydown", (event) => {
    if (isEnterToSend(event)) {
      event.preventDefault();
      enter(event.ctrlKey || event.metaKey);
    } else if (event.key === "Escape" && !event.isComposing && drafts.now() && !drafts.waitsFor()) {
      event.stopPropagation();
      drafts.dismiss();
    }
  });
  function fill(draft: Draft | undefined): void {
    inField = draft ? textOf(draft.item) : "";
    const pictures = filesNow(draft);
    if (
      field.value !== inField ||
      pictures.length !== box.pictures.length ||
      pictures.some((one, at) => one !== box.pictures[at])
    ) {
      box.put({ words: inField, pictures });
    }
  }
  const arrived = (): void => box.putPictures(filesNow(drafts.now()));
  function filesNow(draft: Draft | undefined): Blob[] {
    const attached = draft ? attachmentsOf(draft.item) : [];
    inBox = new Map(attached.map((one) => [one.id, files.get(one, arrived)]));
    return [...inBox.values()];
  }
  return {
    box,
    send,
    enter,
    show() {
      const draft = drafts.now();
      const ids = draft && attachmentsOf(draft.item).map(({ id }) => id);
      const next =
        draft &&
        JSON.stringify([draft.item.id, draft.item.target.length, drafts.timesBegun(), ids]);
      if (next !== shown) {
        shown = next;
        fill(draft);
        if (draft && !drafts.waitsFor()) {
          box.focus();
        }
      } else if (draft && textOf(draft.item) !== inField) {
        fill(draft);
      }
      picture.show();
      const now = draft ? drafts.trouble() : "";
      if (now !== trouble) {
        trouble = now;
        box.keepTelling(trouble);
      }
    },
  };
}
