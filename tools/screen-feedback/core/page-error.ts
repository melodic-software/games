import { recordedAddress } from "./address.ts";
import { masked } from "./mask.ts";

const mostLetters = 300;
const stack = /\n\s+at /;
const quoted = /"[\s\S]*"|"[\s\S]*$/g;
const address = /\bhttps?:\/\/[^\s)'"]+/g;

export function messageWithoutContent(said: string): string {
  const [message = ""] = said.split(stack);
  const [firstLine = ""] = message
    .replaceAll(quoted, '"…"')
    .replaceAll(address, (one) => recordedAddress(one))
    .split("\n");
  return masked(firstLine).slice(0, mostLetters);
}
