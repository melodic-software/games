import { make, say } from "@melodic-software/design-system";

type Trouble = string;
interface Given {
  readonly name: string;
  readonly unit?: string;
  readonly inputMode?: "decimal";
  readonly beside: HTMLElement;
  readonly read: () => string;
  readonly take: (words: string) => Trouble | undefined;
}
export interface WrittenField {
  readonly node: HTMLElement;
  readonly trouble: HTMLElement;
  /** Says for a moment what went wrong here. */
  complain(words: string): void;
  /** Goes there from the control beside it, with the first letter that was typed, if there was one. */
  open(first?: string): void;
  show(): void;
}

const troubleMilliseconds = 3200;

/**
 * The setting as words that can be typed over. Enter takes them, and Esc leaves the old ones. Then
 * the keyboard goes back to the control beside it, if it came from there.
 */
export function writtenField({ name, unit, inputMode, beside, read, take }: Given): WrittenField {
  const input = make("input", {
    class: "figures",
    inputmode: inputMode,
    tabindex: -1,
    "aria-label": name,
    autocomplete: "off",
    spellcheck: "false",
  });
  const trouble = make("p", { class: "row-trouble", role: "alert", hidden: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isFromBeside = false;
  let wordsAtFocus = "";

  function leave(): void {
    if (isFromBeside) {
      beside.focus();
    } else {
      input.blur();
    }
  }
  function forgive(): void {
    clearTimeout(timer);
    trouble.hidden = true;
    input.removeAttribute("aria-invalid");
  }
  function complain(words: string): void {
    forgive();
    say(trouble, words);
    trouble.hidden = false;
    timer = setTimeout(forgive, troubleMilliseconds);
  }
  function tryWords(): void {
    const wrong = take(input.value.trim());
    if (wrong) {
      complain(wrong);
      input.setAttribute("aria-invalid", "true");
    } else {
      forgive();
    }
  }

  input.addEventListener("focus", () => {
    wordsAtFocus = input.value;
    input.select();
  });
  input.addEventListener("blur", () => {
    isFromBeside = false;
    if (input.value !== wordsAtFocus) {
      tryWords();
    }
    input.value = read();
  });
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      if (event.key === "Escape") {
        input.value = wordsAtFocus;
      }
      leave();
    }
  });

  return {
    node: make(
      "label",
      { class: "number-window glass takes-ring" },
      input,
      unit === undefined ? undefined : make("span", { class: "unit", translate: "no" }, unit),
    ),
    trouble,
    complain,
    open(first) {
      isFromBeside = true;
      input.focus();
      if (first !== undefined) {
        input.value = first;
      }
    },
    show() {
      if (!input.matches(":focus")) {
        input.value = read();
      }
    },
  };
}
