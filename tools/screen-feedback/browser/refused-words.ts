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
    case "not-set":
      return word("settings.notSet", { why: error.about });
    case "comment-unknown":
    case "comment-withdrawn":
    case "request-withdrawn":
      return word("refused.gone");
    case "not-sent-yet": {
      const [number, title] = [numberOf(error.about), titleOf(error.about)];
      if (title !== undefined) {
        return word("refused.unsentAnswers", { title });
      }
      return number === undefined ? word("send.failed") : word("refused.unsent", { number });
    }
    default:
      return word("send.failed");
  }
}
