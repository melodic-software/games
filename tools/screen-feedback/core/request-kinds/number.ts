import { placed } from "../mistake.ts";
import { rangeInWords, whyEmpty, whyNotInRange } from "../number-range.ts";
import type { RequestKind } from "./kind.ts";
import { hasOwnWords } from "./own-words.ts";

export const number: RequestKind<"number"> = {
  mistakes(ask) {
    const empty = whyEmpty(ask);
    return empty
      ? placed("min", empty)
      : placed("suggest.answer", ask.suggest && whyNotInRange(ask, ask.suggest.answer));
  },
  whyNotAnswered(ask, given) {
    const { answer } = given;
    if (answer === undefined) {
      return hasOwnWords(given)
        ? undefined
        : { reason: "A number or own words are missing.", allowed: rangeInWords(ask) };
    }
    return typeof answer === "number"
      ? whyNotInRange(ask, answer)
      : { reason: `${JSON.stringify(answer)} is no number.`, allowed: rangeInWords(ask) };
  },
};
