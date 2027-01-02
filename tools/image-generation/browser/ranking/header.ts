import { button, make, quietButton, say } from "@melodic-software/design-system";

import type { Take } from "./keyboard-shortcuts.ts";
import { word } from "./strings.ts";

/** What is asked, the winners so far, and how far you are. */
export function openStrip(winners: HTMLElement, take: Take) {
  const question = make("p", { class: "question", role: "status" });
  const count = make("p", { class: "count" });
  const keys = quietButton({ words: word("strip.keys"), shortcut: "?" }, () =>
    take({ does: "guide" }),
  );
  const back = quietButton({ words: word("strip.back"), shortcut: word("key.backspace") }, () =>
    take({ does: "undo" }),
  );
  const finish = button(
    { words: word("strip.finish"), shortcut: word("key.enter") },
    () => take({ does: "finish" }),
    "go",
  );
  return {
    node: make("header", { class: "strip panel" }, question, winners, count, keys, back, finish),
    ask: (words: string): void => say(question, words),
    showPlace(set: number | undefined, sets: number): void {
      const isResult = set === undefined;
      say(count, isResult ? "" : word("strip.count", { set: set + 1, sets }));
      count.hidden = isResult;
      keys.hidden = isResult;
      back.hidden = !isResult;
      finish.hidden = !isResult;
    },
  };
}
