import { aboutPlace } from "../../core/about.ts";
import { type Details, namesOfRecorded, type PageState } from "../../core/details.ts";
import type { Breadcrumb } from "../../core/recent.ts";

function breadcrumbInText(breadcrumb: Breadcrumb): string {
  switch (breadcrumb.action) {
    case "open":
      return `opened ${breadcrumb.url}`;
    case "click":
      return `clicked ${aboutPlace(breadcrumb.on)}`;
    case "type":
      return `typed in ${aboutPlace(breadcrumb.on)}`;
    case "choose": {
      const what = breadcrumb.option === undefined ? "a value" : `"${breadcrumb.option}"`;
      return `chose ${what} in ${aboutPlace(breadcrumb.on)}`;
    }
    case "drag":
      return `dragged ${aboutPlace(breadcrumb.on)} to ${aboutPlace(breadcrumb.to)}`;
    case "key":
      return `pressed ${breadcrumb.key}`;
  }
}

const mostLettersToTell = 2000;
function tellPageState({ description, now }: PageState) {
  return {
    description,
    now: now.length > mostLettersToTell ? `${now.length} characters. "export" writes them.` : now,
  };
}

export function tellDetails(details: Details) {
  const { breadcrumbs = [], pageErrors = [], failedRequests = [], browser, pageState } = details;
  const events = [
    ...breadcrumbs.map((one) => ({ at: one.at, text: breadcrumbInText(one) })),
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
