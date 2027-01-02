import { hasMark } from "./compose.ts";
import { snapshotsOf } from "./files.ts";
import type { Comment, Reply, Snapshot } from "./generated/feedback-log.ts";
import type { Recent } from "./recent.ts";
import type { Values } from "./settings.ts";

export const namesOfRecorded = ["breadcrumbs", "pageErrors", "failedRequests", "browser"] as const;
export type RecordedName = (typeof namesOfRecorded)[number];
export const detailNames = [...namesOfRecorded, "pageState"] as const;
export type DetailName = (typeof detailNames)[number];
export type Details = Pick<Snapshot["sf:snapshot"], DetailName>;
export type Browser = NonNullable<Details["browser"]>;
export type PageState = NonNullable<Details["pageState"]>;

interface Now {
  readonly settings: Values;
  readonly recent: Recent;
  readonly browser: Browser;
  readonly pageState: PageState | undefined;
}

export function detailsFor(joined: Comment | undefined, now: Now): Details {
  const before = joined ? snapshotsOf(joined) : [];
  const isGoingOn = joined !== undefined && hasMark(joined);
  const since = (isGoingOn && before.at(-1)?.sourceDate) || "";
  const isWanted = (name: DetailName): boolean =>
    before.length === 0
      ? name === "pageState" || now.settings[name]
      : before.some((one) => one["sf:snapshot"][name] !== undefined);
  const newOnes = <Event extends { readonly at: string }>(events: readonly Event[]): Event[] =>
    events.filter(({ at }) => at > since);
  return {
    ...(isWanted("breadcrumbs") && { breadcrumbs: newOnes(now.recent.breadcrumbs) }),
    ...(isWanted("pageErrors") && { pageErrors: newOnes(now.recent.pageErrors) }),
    ...(isWanted("failedRequests") && { failedRequests: newOnes(now.recent.failedRequests) }),
    ...(!isGoingOn && isWanted("browser") && { browser: now.browser }),
    ...(!isGoingOn && isWanted("pageState") && now.pageState && { pageState: now.pageState }),
  };
}

export const detailsOf = (item: Comment | Reply): Details =>
  detailsIn(snapshotsOf(item).map((one) => one["sf:snapshot"]));
function detailsIn(all: readonly Details[]): Details {
  const inAll = <Event>(pick: (one: Details) => Event[] | undefined): Event[] | undefined => {
    const found = all.flatMap((one) => pick(one) ?? []);
    return all.some((one) => pick(one)) ? found : undefined;
  };
  const breadcrumbs = inAll((one) => one.breadcrumbs);
  const pageErrors = inAll((one) => one.pageErrors);
  const failedRequests = inAll((one) => one.failedRequests);
  const browser = all.find((one) => one.browser)?.browser;
  const pageState = all.find((one) => one.pageState)?.pageState;
  return {
    ...(breadcrumbs && { breadcrumbs }),
    ...(pageErrors && { pageErrors }),
    ...(failedRequests && { failedRequests }),
    ...(browser && { browser }),
    ...(pageState && { pageState }),
  };
}

export function withDetailsBefore<Changed extends { id: string; state: Snapshot }>(
  changed: Changed,
  { target }: Comment,
): Changed {
  const before = target.find(({ id }) => id === changed.id)?.state;
  if (typeof before !== "object" || target.some(({ state }) => state === before.id)) {
    return changed;
  }
  const { state } = changed;
  const [was, now] = [before["sf:snapshot"], state["sf:snapshot"]];
  const snapshot = { ...now, ...detailsIn([was, now]) };
  return { ...changed, state: { ...state, "sf:snapshot": snapshot } };
}

function changeSnapshots<Item extends Comment | Reply>(
  item: Item,
  change: (details: Snapshot["sf:snapshot"], id: string) => Snapshot["sf:snapshot"],
): Item {
  return item.motivation === "replying"
    ? item
    : {
        ...item,
        target: item.target.map((one) =>
          typeof one.state === "object"
            ? {
                ...one,
                state: { ...one.state, "sf:snapshot": change(one.state["sf:snapshot"], one.id) },
              }
            : one,
        ),
      };
}
export type LeftOut = ReadonlyMap<string, Details>;
export function withoutDetail<Item extends Comment | Reply>(
  item: Item,
  name: DetailName,
): { readonly item: Item; readonly leftOut: LeftOut } {
  const leftOut = new Map<string, Details>();
  const without = changeSnapshots(item, ({ [name]: detail, ...others }, id) => {
    if (detail !== undefined) {
      leftOut.set(id, { [name]: detail });
    }
    return others;
  });
  return { item: without, leftOut };
}
export function withSameLeftOut(item: Comment, as: Comment): Comment {
  const known = detailsOf(as);
  const isLeftOut = (name: DetailName): boolean =>
    snapshotsOf(as).length > 0 && known[name] === undefined;
  return detailNames.filter(isLeftOut).reduce((rest, name) => withoutDetail(rest, name).item, item);
}
export const withDetail = <Item extends Comment | Reply>(item: Item, leftOut: LeftOut): Item =>
  changeSnapshots(item, (details, id) => ({ ...details, ...leftOut.get(id) }));
