import { withoutQuery } from "./address.ts";

const mostLetters = 300;
const stack = /\n\s+at /;
const quoted = /"[\s\S]*"|"[\s\S]*$/g;
const address = /\bhttps?:\/\/[^\s)'"]+/g;

export const withoutTyped = (text: string, typed: readonly string[]): string =>
  typed
    .toSorted((one, other) => other.length - one.length)
    .flatMap((words) => [words, encodeURIComponent(words.toWellFormed())])
    .reduce((now, words) => now.replaceAll(words, "…"), text);

export function messageWithoutContent(said: string): string {
  const [message = ""] = said.split(stack);
  const [firstLine = ""] = message
    .replaceAll(quoted, '"…"')
    .replaceAll(address, withoutQuery)
    .split("\n");
  return firstLine.slice(0, mostLetters);
}
