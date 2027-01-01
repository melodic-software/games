import type { RequestKind } from "./kind.ts";
import { whyAnswerIsTooMuch } from "./no-answer-field.ts";
import { hasOwnWords } from "./own-words.ts";

export const text: RequestKind<"text"> = {
  mistakes: () => [],
  whyNotAnswered: (_question, given) =>
    whyAnswerIsTooMuch(given, "text") ??
    (hasOwnWords(given) ? undefined : { reason: "Text or a comment with text is missing." }),
};
