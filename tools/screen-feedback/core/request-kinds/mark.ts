import type { RequestKind } from "./kind.ts";
import { whyAnswerIsTooMuch } from "./no-answer-field.ts";

export const mark: RequestKind<"mark"> = {
  mistakes: () => [],
  whyNotAnswered: (_question, given) =>
    whyAnswerIsTooMuch(given, "comments") ??
    (given.comments?.length ? undefined : { reason: "A comment on the page is missing." }),
};
