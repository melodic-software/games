import type { RequestKind } from "./kind.ts";
import { whyAnswerIsTooMuch } from "./no-answer-field.ts";
import { hasOwnWords } from "./own-words.ts";

export const words: RequestKind<"words"> = {
  mistakes: () => [],
  whyNotAnswered: (_ask, given) =>
    whyAnswerIsTooMuch(given, "words") ??
    (hasOwnWords(given) ? undefined : { reason: "Words or a comment with words are missing." }),
};
