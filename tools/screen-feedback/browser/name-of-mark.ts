import type { Comment } from "../core/generated/feedback-log.ts";
import { word } from "./strings.ts";

const mostLetters = 40;

export function nameOfMark({ target: [target] }: Comment): string {
  const quote = target.selector?.find((one) => one.type === "TextQuoteSelector");
  if (quote) {
    const { exact } = quote;
    return exact.length > mostLetters ? `${exact.slice(0, mostLetters).trimEnd()}…` : exact;
  }
  const element = target.selector?.find((one) => one.type === "CssSelector");
  if (!element) {
    return word("about.page");
  }
  const name =
    element.value
      .split(/[ >]+/)
      .at(-1)
      ?.replace(/^#|:nth-of-type\(\d+\)/g, "") ?? "";
  return element.refinedBy ? word("about.target", { name }) : name;
}
