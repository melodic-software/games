import { hasTouchKeys } from "@melodic-software/design-system";

/** What was written on while the rest was on its way. */
export function withoutSent(typed: string, sent: string): string {
  const rest = typed.trimStart();
  return rest.startsWith(sent) ? rest.slice(sent.length).trimStart() : typed;
}

function growWithWords(field: HTMLTextAreaElement): () => void {
  if (CSS.supports("field-sizing", "content")) {
    return () => undefined;
  }
  const fit = (): void => {
    field.style.height = "auto";
    if (field.scrollHeight > 0) {
      field.style.height = `${field.scrollHeight}px`;
    }
  };
  field.addEventListener("input", fit);
  field.addEventListener("focus", fit);
  return fit;
}

/** Lets a field grow with its words, and tells a phone which keyboard to show. */
export function typingIn(field: HTMLTextAreaElement): { put(words: string): void } {
  field.autocapitalize = "sentences";
  field.setAttribute("autocorrect", "on");
  field.spellcheck = true;
  field.enterKeyHint = hasTouchKeys() ? "enter" : "send";
  const fit = growWithWords(field);
  return {
    put(words) {
      field.value = words;
      fit();
    },
  };
}
