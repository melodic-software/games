import { aboutPlace } from "../../core/about.ts";
import { type Details, namesOfRecorded, type PageState } from "../../core/details.ts";
import type { Action } from "../../core/recent.ts";

function actionInText(action: Action): string {
  switch (action.action) {
    case "open":
      return `opened ${action.url}`;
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

const mostLettersToTell = 2000;
function tellPageState({ about, now }: PageState) {
  return {
    about,
    now: now.length > mostLettersToTell ? `${now.length} letters. "export" writes them.` : now,
  };
}

export function tellDetails(details: Details) {
  const { actions = [], pageErrors = [], failedRequests = [], browser, pageState } = details;
  const events = [
    ...actions.map((one) => ({ at: one.at, text: actionInText(one) })),
    ...pageErrors.map(({ at, message }) => ({ at, text: `page error: ${message}` })),
    ...failedRequests.map(({ at, method, url, status = "without an answer" }) => ({
      at,
      text: `failed request: ${method} ${url} ${status}`,
    })),
  ].toSorted((one, other) => Date.parse(one.at) - Date.parse(other.at));
  const leftOut = namesOfRecorded.filter((name) => details[name] === undefined);
  return {
    breadcrumbs: events.map(({ at, text }) => `${at} ${text}`),
    ...(browser && { browser }),
    ...(pageState && { pageState: tellPageState(pageState) }),
    ...(leftOut.length > 0 && { leftOut }),
  };
}
