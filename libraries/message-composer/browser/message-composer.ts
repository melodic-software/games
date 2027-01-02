import {
  hasTouchKeys,
  isEnterToSend,
  make,
  type PartsScreen,
  say,
} from "@melodic-software/design-system";

import type { PasteTarget } from "./attachments/arriving-files.ts";
import { choosePictures, type OpenPicture } from "./attachments/image-attachments.ts";
import type { FileLimits, PictureLimits, PictureSigns } from "./attachments/limits.ts";
import { countLetters } from "./character-count.ts";
import { attempts, type Deliver, type Written } from "./idempotency-key.ts";
import { word } from "./strings.ts";
import { typingIn, withoutSent } from "./text-area.ts";

export type { Deliver, Written };

interface Given {
  readonly screen?: Pick<PartsScreen, "wear">;
  readonly name: string;
  readonly hint?: string;
  readonly letters: number;
  readonly draft?: { read(): string; keep(words: string): void };
  readonly pictures?: PictureLimits | FileLimits | undefined;
  readonly pictureSigns?: PictureSigns;
  readonly pasteOn?: PasteTarget;
  readonly openPicture?: OpenPicture;
  readonly keys?: readonly { readonly words?: string; readonly deliver: Deliver }[];
  readonly beside?: readonly Node[];
  readonly staysAfterSending?: boolean;
  readonly changed?: () => void;
}
export interface WritingBox {
  readonly node: HTMLElement;
  readonly field: HTMLTextAreaElement;
  readonly words: string;
  readonly pictures: readonly Blob[];
  readonly isEmpty: boolean;
  readonly isBusy: boolean;
  put(written: Written): void;
  putPictures(pictures: readonly Blob[]): void;
  /** As if they had been dropped on the box, with its limits. */
  takeFiles(files: readonly File[]): void;
  /** Whether it arrived. What was written stays until then. */
  send(deliver: Deliver): Promise<boolean>;
  tell(words: string): void;
  keepTelling(words: string): void;
  rename(name: string, hint?: string): void;
  focus(): void;
  dispose(): void;
}

/** The styles of the box, for a page that makes one before it has a screen: `screen.wear(writingLook)`. */
export const writingLook = new URL("./message-composer.css", import.meta.url).href;

/** What to say when nothing says why it did not arrive. */
export const notSent = word("send.failed");
/** The words, or a sentence in their place when somebody sent only pictures. */
export const wordsOf = ({ words, pictures }: Written): string =>
  words === "" && pictures.length > 0 ? word("pictures.alone") : words;

/** A field that grows with its words, takes pictures, and keeps everything until it has arrived. */
export function openWritingBox(given: Given): WritingBox {
  const { screen, name, hint = name, draft, keys = [], beside = [], changed } = given;
  screen?.wear(writingLook);
  const field = make("textarea", {
    class: "field writing-field",
    rows: 1,
    placeholder: hint,
    "aria-label": name,
  });
  const told = make("p", { class: "writing-told", role: "status" });
  const lasting = make("p", { class: "writing-lasting", role: "status" });
  const node = make("div", { class: "writing takes-hands" });
  const typing = typingIn(field);
  const letters = countLetters(field, given.letters);
  const chosen =
    given.pictures &&
    choosePictures({
      box: node,
      field,
      limits: given.pictures,
      signs: given.pictureSigns ?? {},
      pasteOn: given.pasteOn,
      open: given.openPicture,
      tell,
      changed: () => changed?.(),
    });
  const sending = attempts();
  let isBusy = false;

  function tell(words: string): void {
    say(told, words);
  }
  function putWords(words: string): void {
    typing.put(words);
    letters.draw();
    draft?.keep(words);
  }
  const wordsNow = (): string => field.value.trim();
  const isEmpty = (): boolean => wordsNow() === "" && (chosen?.isEmpty ?? true);

  async function deliverAll(deliver: Deliver): Promise<string | undefined> {
    const pictures = (await chosen?.all()) ?? [];
    const attempt = sending.next(deliver, { words: wordsNow(), pictures });
    const problem = await deliver(attempt);
    if (problem === undefined) {
      sending.arrived();
      putWords(withoutSent(field.value, attempt.words));
      chosen?.drop(attempt.pictures);
    }
    return problem;
  }
  async function send(deliver: Deliver): Promise<boolean> {
    if (isBusy || letters.isOver()) {
      return false;
    }
    isBusy = true;
    node.ariaBusy = "true";
    tell(word("send.sending"));
    let problem: string | undefined = notSent;
    try {
      problem = await deliverAll(deliver);
    } catch (error) {
      reportError(error);
    }
    isBusy = false;
    node.ariaBusy = null;
    tell(problem ?? "");
    changed?.();
    return problem === undefined;
  }
  async function sendWritten(deliver: Deliver): Promise<void> {
    const stays = given.staysAfterSending || hasTouchKeys();
    if (!isEmpty() && (await send(deliver)) && !stays) {
      field.blur();
    }
  }

  field.addEventListener("input", () => {
    draft?.keep(field.value);
    changed?.();
  });
  field.addEventListener("keydown", (event) => {
    const [first] = keys;
    if (first && isEnterToSend(event)) {
      event.preventDefault();
      void sendWritten(first.deliver);
    } else if (event.key === "Escape" && !event.isComposing) {
      field.blur();
    }
  });
  typing.put(draft?.read() ?? "");
  letters.draw();
  const sendKeys = keys.map(({ words = word("send"), deliver }) =>
    make(
      "button",
      { type: "button", class: "writing-send", onclick: () => void sendWritten(deliver) },
      make("span", { class: "button-words" }, words),
    ),
  );
  const add = chosen?.add ?? [];
  const isOneLine = add.length > 0 && keys.length === 0;
  node.append(
    isOneLine ? make("div", { class: "writing-line" }, field, ...add, ...beside) : field,
    make(
      "div",
      { class: "writing-foot" },
      ...(isOneLine ? [] : add),
      chosen?.shown,
      ...(isOneLine ? [] : beside),
      make("div", { class: "writing-says" }, letters.node, told, lasting),
      ...sendKeys,
    ),
  );
  return {
    node,
    field,
    get words() {
      return wordsNow();
    },
    get pictures() {
      return chosen?.now() ?? [];
    },
    get isEmpty() {
      return isEmpty();
    },
    get isBusy() {
      return isBusy;
    },
    put({ words, pictures }) {
      putWords(words);
      chosen?.put(pictures);
      tell("");
    },
    putPictures: (pictures) => chosen?.put(pictures),
    takeFiles: (files) => chosen?.take(files),
    send,
    tell,
    keepTelling: (words) => say(lasting, words),
    rename(next, asks = next) {
      field.placeholder = asks;
      field.ariaLabel = next;
    },
    focus: () => field.focus(),
    dispose: () => chosen?.dispose(),
  };
}
