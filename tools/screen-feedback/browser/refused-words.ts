import { collapsedHere } from "../core/collapsed-here.ts";
import { Refused } from "../core/refused.ts";
import { word } from "./strings.ts";

interface Names {
  readonly numberOf: (item: string) => number | undefined;
  readonly titleOf: (request: string) => string | undefined;
}

export function wordsForPerson(error: unknown, { numberOf, titleOf }: Names): string {
  if (!(error instanceof Refused)) {
    return word("send.failed");
  }
  switch (error.reason) {
    case "nothing-said":
      return word("refused.nothing");
    case "too-long": {
      const number = numberOf(error.about);
      return number === undefined ? word("send.failed") : word("refused.long", { number });
    }
    case "comment-unknown":
    case "comment-withdrawn":
    case "request-withdrawn":
      return word("refused.gone");
    case "has-draft": {
      const [number, title] = [numberOf(error.about), titleOf(error.about)];
      if (title !== undefined) {
        return word("refused.draftAnswers", { title });
      }
      return number === undefined ? word("send.failed") : word("refused.draft", { number });
    }
    default:
      return word("send.failed");
  }
}

export function whyNotSaved(error: unknown, value?: unknown): string {
  if (!(error instanceof Refused && error.reason === "not-set")) {
    return word("settings.notSaved");
  }
  const isCollapsed = collapsedHere(value, error);
  if (isCollapsed === undefined) {
    return word("settings.notSet", { why: error.about });
  }
  return word(isCollapsed ? "panel.collapsedHere" : "panel.expandedHere", { why: error.about });
}
