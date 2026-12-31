import { aboutPlace } from "./about.ts";
import { type Details, detailNames } from "./details.ts";
import type { Action } from "./recent.ts";

function actionInWords(action: Action): string {
  switch (action.action) {
    case "open":
      return `opened ${action.address}`;
    case "click":
      return `clicked ${aboutPlace(action.on)}`;
    case "type":
      return `typed in ${aboutPlace(action.on)}`;
    case "choose": {
      const what = action.option === undefined ? "a value" : `"${action.option}"`;
      return `chose ${what} in ${aboutPlace(action.on)}`;
    }
    case "drag":
      return `dragged ${aboutPlace(action.on)} to ${aboutPlace(action.to)}`;
    case "key":
      return `pressed ${action.key}`;
  }
}

export function tellDetails(details: Details) {
  const { actions = [], pageErrors = [], failedRequests = [], browser } = details;
  const events = [
    ...actions.map((one) => ({ at: one.at, words: actionInWords(one) })),
    ...pageErrors.map(({ at, message }) => ({ at, words: `page error: ${message}` })),
    ...failedRequests.map(({ at, method, address, status = "without an answer" }) => ({
      at,
      words: `failed request: ${method} ${address} ${status}`,
    })),
  ].toSorted((one, other) => Date.parse(one.at) - Date.parse(other.at));
  const leftOut = detailNames.filter((name) => details[name] === undefined);
  return {
    before: events.map(({ at, words }) => `${at} ${words}`),
    ...(browser && { browser }),
    ...(leftOut.length > 0 && { leftOut }),
  };
}
