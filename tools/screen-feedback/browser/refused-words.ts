import { Refused } from "../core/refused.ts";
import { word } from "./strings.ts";

/** Says to the person why something was not sent. */
export function wordsForPerson(error: unknown, numberOf: (item: string) => number): string {
  if (!(error instanceof Refused)) {
    return word("send.failed");
  }
  switch (error.reason) {
    case "nothing-said":
      return word("refused.nothing");
    case "too-long":
      return word("refused.long", { number: numberOf(error.about) });
    case "comment-unknown":
    case "comment-withdrawn":
      return word("refused.gone");
    default:
      return word("send.failed");
  }
}
