import { rootsIn } from "./private.ts";

const fewestLetters = 4;
const mostKept = 50;
const mostLettersTold = 2000;
const written =
  'input:not([type=hidden i], [type=checkbox i], [type=radio i]), textarea, [contenteditable]:not([contenteditable="false" i])';

const piecesOf = (node: Node): string[] =>
  node.childNodes.length > 0
    ? [node.textContent ?? "", ...[...node.childNodes].flatMap(piecesOf)]
    : [node.textContent ?? ""];
function textsOf(field: Element): string[] {
  if (field instanceof HTMLSelectElement) {
    return [...field.selectedOptions].flatMap(({ label, value }) => [label, value]);
  }
  const isEditor = (field as HTMLElement).isContentEditable;
  return isEditor ? piecesOf(field) : (field as HTMLInputElement).value.split("\n");
}
const wordsIn = (field: Element): string[] =>
  textsOf(field)
    .map((text) => text.trim())
    .filter(({ length }) => length >= fewestLetters);

export function writtenOn([target]: readonly EventTarget[]): Element | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }
  const isWritten = target.matches(`${written}, select`);
  return isWritten || (target as HTMLElement).isContentEditable ? target : undefined;
}

export function watchTyped(
  signal: AbortSignal,
  tell?: (words: readonly string[]) => void,
): () => string[] {
  const kept = new Set<string>();
  const lastIn = new WeakMap<Element, string[]>();
  addEventListener(
    "input",
    (event) => {
      const field = writtenOn(event.composedPath());
      if (!field) {
        return;
      }
      for (const before of lastIn.get(field) ?? []) {
        kept.delete(before);
      }
      const words = wordsIn(field);
      lastIn.set(field, words);
      for (const one of words) {
        kept.delete(one);
        kept.add(one);
      }
      for (const oldest of [...kept].slice(0, -mostKept)) {
        kept.delete(oldest);
      }
      tell?.([...kept].filter(({ length }) => length <= mostLettersTold));
    },
    { capture: true, passive: true, signal },
  );
  return () => {
    const fields = rootsIn().flatMap((root) => [...root.querySelectorAll(written)]);
    return [...fields.flatMap(wordsIn), ...kept];
  };
}
