import type { Comment } from "../core/generated/feedback-log.ts";
import { word } from "./strings.ts";

const mostLetters = 40;

/** What a comment is about, as the person would call it. */
export function nameOfMark({ target: [spot] }: Comment): string {
  const quote = spot.selector?.find((one) => one.type === "TextQuoteSelector");
  if (quote) {
    const { exact } = quote;
    return exact.length > mostLetters ? `${exact.slice(0, mostLetters).trimEnd()}…` : exact;
  }
  const element = spot.selector?.find((one) => one.type === "CssSelector");
  if (!element) {
    return word("about.page");
  }
  // Why: the sign before an id says something to an agent, not to a person.
  const name =
    element.value
      .split(/[ >]+/)
      .at(-1)
      ?.replace(/^#|:nth-of-type\(\d+\)/g, "") ?? "";
  return element.refinedBy ? word("about.spot", { name }) : name;
}
