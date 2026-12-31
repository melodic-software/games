import { pageAt } from "./address.ts";
import { isResponse } from "./annotation.ts";
import type { Request, Response } from "./generated/feedback-log.ts";
import { isAboutRequest, type RequestThread, type State } from "./log.ts";
import type { AnswerToRequest } from "./response.ts";

export interface RequestNow {
  readonly request: Request;
  readonly page: string;
  readonly isReplaced: boolean;
  readonly isFinished: boolean;
  readonly answers: readonly AnswerToRequest[];
}

export function requestsOldestFirst({ threads }: Pick<State, "threads">): RequestThread[] {
  const order = ({ request: { created, id } }: RequestThread): string => `${created} ${id}`;
  return [...threads.values()]
    .filter(isAboutRequest)
    .toSorted((one, other) => (order(one) < order(other) ? -1 : 1));
}
const pageOf = ({ request }: RequestThread): string => pageAt(request.target[0].source);

const responsesThatCount = ({ messages }: RequestThread): Response[] =>
  messages
    .map(({ item }) => item)
    .filter(isResponse)
    .filter((response) => response["sf:status"] !== "withdrawn");

function byWhatItAnswers(answer: AnswerToRequest): (readonly [string, AnswerToRequest])[] {
  if ("tuned" in answer) {
    return answer.tuned.map((one) => [`value ${one.value}`, { tuned: [one] }]);
  }
  return [["ask" in answer ? `ask ${answer.ask}` : `value ${answer.value}`, answer]];
}
function newestAnswers(responses: readonly Response[]): AnswerToRequest[] {
  const all = responses.flatMap((response) => response["sf:response"].answers);
  const newest = [...new Map(all.flatMap(byWhatItAnswers)).values()];
  const [first, ...rest] = newest.flatMap((one) => ("tuned" in one ? one.tuned : []));
  const others = newest.filter((one) => !("tuned" in one));
  return first ? [...others, { tuned: [first, ...rest] }] : others;
}

export function requestsNow(state: Pick<State, "threads">): RequestNow[] {
  const threads = requestsOldestFirst(state);
  const newestOn = new Map(threads.map((thread) => [pageOf(thread), thread]));
  return threads.map((thread) => {
    const responses = responsesThatCount(thread);
    const page = pageOf(thread);
    return {
      request: thread.request,
      page,
      isReplaced: newestOn.get(page) !== thread,
      isFinished: responses.at(-1)?.["sf:response"].isFinished ?? false,
      answers: newestAnswers(responses),
    };
  });
}
export const requestOn = (state: Pick<State, "threads">, page: string): RequestNow | undefined =>
  requestsNow(state).findLast((one) => one.page === pageAt(page));
