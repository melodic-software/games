import { recordedAddress } from "./address.ts";
import type { Snapshot } from "./generated/feedback-log.ts";

type Circumstances = Snapshot["sf:snapshot"];
export type Action = NonNullable<Circumstances["actions"]>[number];
export type Located = Extract<Action, { action: "click" | "type" }>["on"];
export type PageError = NonNullable<Circumstances["pageErrors"]>[number];
export type FailedRequest = NonNullable<Circumstances["failedRequests"]>[number];

export interface Recent {
  readonly actions: readonly Action[];
  readonly pageErrors: readonly PageError[];
  readonly failedRequests: readonly FailedRequest[];
}
export type RecentName = keyof Recent;
export type Happened = {
  readonly [Name in RecentName]: { readonly name: Name; readonly event: Recent[Name][number] };
}[RecentName];

export const recordedAction = (action: Action, typed: readonly string[]): Action =>
  JSON.parse(JSON.stringify(action), (name, value) =>
    name === "source" || name === "address" ? recordedAddress(value, typed) : value,
  );

export const nothingRecent: Recent = { actions: [], pageErrors: [], failedRequests: [] };
const most: Readonly<Record<RecentName, number>> = {
  actions: 50,
  pageErrors: 20,
  failedRequests: 20,
};

export function withEvent(recent: Recent, { name, event }: Happened): Recent {
  const all = [...recent[name], event].toSorted((one, other) =>
    one.at === other.at ? 0 : one.at < other.at ? -1 : 1,
  );
  return { ...recent, [name]: all.slice(-most[name]) };
}
