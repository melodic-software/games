import { lever, make, type OwnIcon, openMenu } from "@melodic-software/design-system";

import {
  type FilterName,
  filterAtStart,
  passes,
  type SortingName,
  sortingAtStart,
  type Wanted,
} from "#core/comment-list.ts";
import type { KnownComment } from "#core/query.ts";

import { asControl, isUsable } from "../../controls.ts";
import { quietKey } from "../../keys.ts";
import type { View } from "../../slice.ts";
import { word } from "../../strings.ts";

const filters = ["question", "new", "open", "done", "all"] as const satisfies FilterName[];
const counted = ["question", "new"] as const satisfies FilterName[];
const orders = ["number", "newest", "agent"] as const satisfies readonly SortingName[];
const sortPicture: OwnIcon = {
  name: "sort",
  lines: "M5 3v10M2.7 10.7 5 13l2.3-2.3M11 13V3M8.7 5.3 11 3l2.3 2.3",
};

interface Around {
  readonly changed: () => void;
  readonly filter: (filter: FilterName) => void;
  readonly sort: (sorting: SortingName) => void;
  readonly markAllSeen: () => void;
}

export function openFind({ changed, filter, sort: sortBy, markAllSeen }: Around) {
  let used = sortingAtStart;
  const which = lever({
    name: word("find.which"),
    options: filters.map((value) => ({
      value,
      words: `${word(`find.${value}`)} `,
      help: word(`find.${value}Help`),
    })),
    now: filterAtStart,
    look: "small",
    choose: filter,
  });
  const seeAll = quietKey(
    { words: word("find.seeAll"), help: word("find.seeAllHelp") },
    markAllSeen,
  );
  const search = asControl(
    "search",
    make("input", {
      type: "search",
      class: "search",
      placeholder: word("find.search"),
      "aria-label": word("find.searchName"),
      title: word("find.searchHelp"),
      oninput: changed,
    }),
  );
  const sort = quietKey({ words: "", icon: sortPicture, name: word("find.sort") }, () => {
    openMenu(
      sort,
      word("find.sort"),
      orders.map((order) => ({
        words: word(`find.${order}`),
        help: word(`find.${order}Help`),
        ...(order === used && { note: word("find.isUsed") }),
        choose: () => sortBy(order),
      })),
    );
  });
  sort.ariaHasPopup = "menu";
  return {
    filters: make("div", { class: "filters" }, which.node, seeAll),
    keys: make("div", { class: "find" }, search, sort),
    wanted: ({ filter, sorting, seen, settings }: View, opened: string | undefined): Wanted => ({
      filter,
      seen,
      opened,
      search: isUsable(settings.now, "search") ? search.value : "",
      sorting,
    }),
    show({ filter, sorting, seen }: View, known: readonly KnownComment[]): void {
      used = sorting;
      which.show(filter);
      for (const one of counted) {
        const count = known.filter((comment) => passes(one, comment, seen)).length;
        which.note(one, count > 0 ? String(count) : "");
      }
      seeAll.hidden = filter !== "new" || !known.some((one) => passes("new", one, seen));
      sort.title = `${word(`find.${sorting}`)}: ${word(`find.${sorting}Help`)}`;
      for (const control of [search, sort]) {
        control.disabled = known.length === 0;
      }
    },
  };
}
