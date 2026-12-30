import type { Some } from "./annotation.ts";
import type { Action, TextQuoteSelector } from "./generated/feedback-log.ts";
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

/** Something private was meant for the tool, or typed into a field. It has no room for what it was. */
export type Seen =
  | { readonly type: "action"; readonly action: Action }
  | { readonly type: "modifier-down"; readonly key: string; readonly at: string }
  | { readonly type: "modifier-up" }
  | { readonly type: "private" };

/**
 * Notes what a person does on the page. A modifier may begin a shortcut of the tool, so it counts only
 * when it is let go or used on the page.
 */
export function actionRecorder(note: (actions: Some<Action>) => void): (seen: Seen) => void {
  let held: Action[] = [];
  let lastKey: string | undefined;
  return (seen) => {
    if (seen.type === "modifier-down") {
      if (seen.key !== lastKey) {
        held.push({ action: "key", key: seen.key, at: seen.at });
        lastKey = seen.key;
      }
      return;
    }
    const action = seen.type === "action" ? [seen.action] : [];
    const isHeldPartOfKey = action[0]?.action === "key";
    const before = seen.type === "private" || isHeldPartOfKey ? [] : held;
    held = [];
    lastKey = undefined;
    const [first, ...rest] = [...before, ...action];
    if (first) {
      note([first, ...rest]);
    }
  };
}
