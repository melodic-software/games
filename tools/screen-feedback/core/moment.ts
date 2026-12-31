import type { Some } from "./annotation.ts";
import type { Action, TextQuoteSelector } from "./generated/feedback-log.ts";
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

export type Seen =
  | { readonly type: "action"; readonly action: Action }
  | { readonly type: "modifier-down"; readonly key: string; readonly at: string }
  | { readonly type: "modifier-up" }
  | { readonly type: "private" };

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
