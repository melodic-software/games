import { placed } from "../mistake.ts";
import { rangeInWords, whyEmpty, whyNotInRange } from "../number-range.ts";
import type { RequestKind } from "./kind.ts";
import { hasOwnWords } from "./own-words.ts";

export const number: RequestKind<"number"> = {
  mistakes(question) {
    const empty = whyEmpty(question);
    return empty
      ? placed("min", empty)
      : placed(
          "suggestion.answer",
          question.suggestion && whyNotInRange(question, question.suggestion.answer),
        );
  },
  whyNotAnswered(question, given) {
    const { answer } = given;
    if (answer === undefined) {
      return hasOwnWords(given)
        ? undefined
        : { reason: "A number or own words are missing.", allowed: rangeInWords(question) };
    }
    return typeof answer === "number"
      ? whyNotInRange(question, answer)
      : { reason: `${JSON.stringify(answer)} is not a number.`, allowed: rangeInWords(question) };
  },
};
