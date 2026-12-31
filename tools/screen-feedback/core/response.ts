import type { Response } from "./generated/feedback-log.ts";

export type AnswerToRequest = Response["sf:response"]["answers"][number];

export const textsIn = ({ "sf:response": { answers } }: Response): string[] =>
  answers
    .flatMap((one) => ("ask" in one && !("isSkipped" in one) ? [one.words, one.answer].flat() : []))
    .filter((one) => typeof one === "string");

const saysSomething = (one: AnswerToRequest): boolean =>
  !("ask" in one) ||
  "isSkipped" in one ||
  [one.answer, one.words, one.comments].some((said) => said !== undefined);

export function isResponseWorthSending(response: Response): boolean {
  const { isFinished, answers } = response["sf:response"];
  return (
    (isFinished || answers.length > 0) &&
    answers.every(saysSomething) &&
    textsIn(response).every((text) => text.trim() !== "")
  );
}
