import type { Response } from "./generated/feedback-log.ts";

export type AnswerToRequest = Response["sf:response"]["answers"][number];

export const isEmptyResponse = ({ "sf:response": said }: Response): boolean =>
  !said.isFinished && said.answers.length === 0;

export const textsIn = ({ "sf:response": { answers } }: Response): string[] =>
  answers
    .flatMap((one) =>
      "question" in one && !("isSkipped" in one) ? [one.text, one.answer].flat() : [],
    )
    .filter((one) => typeof one === "string");

export function eachAlone(answer: AnswerToRequest): (readonly [string, AnswerToRequest])[] {
  if ("tuned" in answer) {
    return answer.tuned.map((one) => [`value ${one.value}`, { tuned: [one] }]);
  }
  return [["question" in answer ? `question ${answer.question}` : `value ${answer.value}`, answer]];
}
export function newestAnswers(all: readonly AnswerToRequest[]): AnswerToRequest[] {
  const newest = [...new Map(all.flatMap(eachAlone)).values()];
  const [first, ...rest] = newest.flatMap((one) => ("tuned" in one ? one.tuned : []));
  const others = newest.filter((one) => !("tuned" in one));
  return first ? [...others, { tuned: [first, ...rest] }] : others;
}

const saysSomething = (one: AnswerToRequest): boolean =>
  !("question" in one) ||
  "isSkipped" in one ||
  [one.answer, one.text, one.comments].some((said) => said !== undefined);

export function isResponseWorthSending(response: Response): boolean {
  const { isFinished, answers } = response["sf:response"];
  return (
    (isFinished || answers.length > 0) &&
    answers.every(saysSomething) &&
    textsIn(response).every((text) => text.trim() !== "")
  );
}
