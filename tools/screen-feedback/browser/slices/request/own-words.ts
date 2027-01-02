import { isEnterToSend, make } from "@melodic-software/design-system";

import { limits } from "#core/limits.ts";

import { word } from "../../strings.ts";

interface Given {
  readonly name: string;
  readonly hint: string;
  readonly write: (words: string) => void;
  readonly goOn: () => void;
}
export interface OwnWords {
  readonly field: HTMLTextAreaElement;
  show(words: string): void;
}

const isLetter = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean =>
  /^[^\s\d]$/u.test(key) && !(ctrlKey || metaKey || altKey);

export function leadToWords(
  options: HTMLElement,
  field: HTMLElement,
  lacksWords: () => boolean,
): { chosen(): void } {
  let isByArrow = false;
  options.addEventListener("pointerdown", () => {
    isByArrow = false;
  });
  options.addEventListener(
    "keydown",
    (event) => {
      isByArrow = event.key.startsWith("Arrow");
      if (lacksWords() && isLetter(event)) {
        event.stopPropagation();
        field.focus();
      }
    },
    { capture: true },
  );
  return {
    chosen() {
      if (isByArrow) {
        return;
      }
      field.focus();
      setTimeout(() => {
        if (options.matches(":focus-within")) {
          field.focus();
        }
      });
    },
  };
}

export function ownWords({ name, hint, write, goOn }: Given): OwnWords {
  const field = make("textarea", {
    class: "field writing-field own-words",
    rows: 1,
    maxlength: limits.letters,
    "aria-label": name,
    placeholder: hint,
    title: word("request.ownWordsHelp"),
    onfocus: () => field.scrollIntoView({ block: "nearest" }),
    oninput: () => write(field.value),
    onkeydown(event: KeyboardEvent) {
      if (isEnterToSend(event)) {
        event.preventDefault();
        goOn();
      }
    },
  });
  return {
    field,
    show(words) {
      if (!field.matches(":focus") && field.value !== words) {
        field.value = words;
      }
    },
  };
}
