import { rootsIn } from "./private.ts";

const fewestLetters = 4;
const written = "input:not([type=hidden i], [type=checkbox i], [type=radio i]), textarea";
type Field = HTMLInputElement | HTMLTextAreaElement;

export function watchTyped(signal: AbortSignal): () => string[] {
  const typed = new Map<Field, string>();
  addEventListener(
    "input",
    ({ target }) => {
      if (target instanceof Element && target.matches(written)) {
        typed.set(target as Field, (target as Field).value);
      }
    },
    { capture: true, passive: true, signal },
  );
  return () => {
    const fields = rootsIn().flatMap((root) => [...root.querySelectorAll<Field>(written)]);
    return [...fields.map(({ value }) => value), ...typed.values()]
      .map((value) => value.trim())
      .filter(({ length }) => length >= fewestLetters);
  };
}
