import { make } from "@melodic-software/design-system";

/** A place to write that gives the keyboard back with Esc. */
export function wordsField(
  given: Readonly<Record<string, string>>,
  write: (words: string) => void,
): HTMLTextAreaElement {
  const field = make("textarea", { class: "field", ...given });
  field.addEventListener("input", () => write(field.value));
  field.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      field.blur();
    }
  });
  return field;
}

/** The same words again would move the place where somebody writes. */
export function putWords(field: HTMLTextAreaElement, words: string): void {
  if (field.value !== words) {
    field.value = words;
  }
}
