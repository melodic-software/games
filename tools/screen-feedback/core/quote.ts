import type { TextQuoteSelector } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";

interface Part {
  readonly start: number;
  readonly end: number;
}

export function quoteOf(unmaskedText: string, part: Part, row: Part = part): TextQuoteSelector {
  let { start, end } = row;
  const occursOnce = (): boolean => {
    const text = unmaskedText.slice(start, end);
    return unmaskedText.indexOf(text) === unmaskedText.lastIndexOf(text);
  };
  for (let words = 0; words < limits.wordsAroundQuote && !occursOnce(); words += 1) {
    start = unmaskedText.lastIndexOf(" ", start - 2) + 1;
    const next = unmaskedText.indexOf(" ", end + 1);
    end = next < 0 ? unmaskedText.length : next;
  }
  return {
    type: "TextQuoteSelector",
    exact: unmaskedText.slice(part.start, part.end),
    ...(start < part.start && { prefix: unmaskedText.slice(start, part.start) }),
    ...(end > part.end && { suffix: unmaskedText.slice(part.end, end) }),
  };
}
