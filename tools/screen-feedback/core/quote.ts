import type { TextQuoteSelector } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";

interface Part {
  readonly start: number;
  readonly end: number;
}

/**
 * Quotes a part of a page with its row, and with more words around it as long as the same text stands
 * there twice. The page is its text with single spaces, without fields and masked parts.
 */
export function quoteOf(page: string, part: Part, row: Part = part): TextQuoteSelector {
  let { start, end } = row;
  const occursOnce = (): boolean => {
    const text = page.slice(start, end);
    return page.indexOf(text) === page.lastIndexOf(text);
  };
  for (let words = 0; words < limits.wordsAroundQuote && !occursOnce(); words += 1) {
    start = page.lastIndexOf(" ", start - 2) + 1;
    const next = page.indexOf(" ", end + 1);
    end = next < 0 ? page.length : next;
  }
  return {
    type: "TextQuoteSelector",
    exact: page.slice(part.start, part.end),
    ...(start < part.start && { prefix: page.slice(start, part.start) }),
    ...(end > part.end && { suffix: page.slice(part.end, end) }),
  };
}
