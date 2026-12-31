import { pageAt } from "./address.ts";
import { isResponse } from "./annotation.ts";
import type { Request, Response } from "./generated/feedback-log.ts";
import { isAboutRequest, type RequestThread, type State } from "./log.ts";
import { type AnswerToRequest, newestAnswers } from "./response.ts";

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

export const responsesThatCount = ({ messages }: RequestThread): Response[] =>
  messages
    .map(({ item }) => item)
    .filter(isResponse)
    .filter((response) => response["sf:status"] !== "withdrawn");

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
      answers: newestAnswers(responses.flatMap((one) => one["sf:response"].answers)),
    };
  });
}
const pagesOf = ({ request, page }: RequestNow): string[] => [
  page,
  ...request["sf:request"].steps.flatMap((step) =>
    step.page === undefined ? [] : pageAt(new URL(step.page, page).href),
  ),
];
export const requestOn = (state: Pick<State, "threads">, page: string): RequestNow | undefined =>
  requestsNow(state).findLast((one) => !one.isReplaced && pagesOf(one).includes(pageAt(page)));
