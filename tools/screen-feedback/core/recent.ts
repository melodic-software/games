import type { Snapshot } from "./generated/feedback-log.ts";
import { recordedUrl } from "./url.ts";

type Circumstances = Snapshot["sf:snapshot"];
export type Breadcrumb = NonNullable<Circumstances["breadcrumbs"]>[number];
export type Located = Extract<Breadcrumb, { action: "click" | "type" }>["on"];
type PageError = NonNullable<Circumstances["pageErrors"]>[number];
type FailedRequest = NonNullable<Circumstances["failedRequests"]>[number];

export interface Recent {
  readonly breadcrumbs: readonly Breadcrumb[];
  readonly pageErrors: readonly PageError[];
  readonly failedRequests: readonly FailedRequest[];
}
type RecentName = keyof Recent;
export type Happened = {
  readonly [Name in RecentName]: { readonly name: Name; readonly event: Recent[Name][number] };
}[RecentName];

export const recordedBreadcrumb = (breadcrumb: Breadcrumb, typed: readonly string[]): Breadcrumb =>
  JSON.parse(JSON.stringify(breadcrumb), (name, value) =>
    name === "source" || name === "url" ? recordedUrl(value, typed) : value,
  );

export const nothingRecent: Recent = { breadcrumbs: [], pageErrors: [], failedRequests: [] };
const most: Readonly<Record<RecentName, number>> = {
  breadcrumbs: 50,
  pageErrors: 20,
  failedRequests: 20,
};

export function withEvent(recent: Recent, { name, event }: Happened): Recent {
  const all = [...recent[name], event].toSorted((one, other) =>
    one.at === other.at ? 0 : one.at < other.at ? -1 : 1,
  );
  return { ...recent, [name]: all.slice(-most[name]) };
}
