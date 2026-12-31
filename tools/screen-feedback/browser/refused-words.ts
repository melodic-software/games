import { Refused } from "../core/refused.ts";
import { word } from "./strings.ts";

export function wordsForPerson(
  error: unknown,
  numberOf: (item: string) => number | undefined,
): string {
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
    case "not-set":
      return word("settings.notSet", { why: error.about });
    case "comment-unknown":
    case "comment-withdrawn":
      return word("refused.gone");
    case "not-sent-yet": {
      const number = numberOf(error.about);
      return number === undefined ? word("send.failed") : word("refused.unsent", { number });
    }
    default:
      return word("send.failed");
  }
}
