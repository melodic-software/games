import { make, type OwnIcon, openMenu, radioGroup } from "@melodic-software/design-system";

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
import { quietButton } from "../../keys.ts";
import type { View } from "../../slice.ts";
import { word } from "../../strings.ts";

const filters = ["question", "unread", "open", "resolved", "all"] as const satisfies FilterName[];
const counted = ["question", "unread"] as const satisfies FilterName[];
const orders = ["number", "lastUpdated", "status"] as const satisfies readonly SortingName[];
const helpOfOrder: Readonly<Partial<Record<SortingName, string>>> = {
  number: word("find.numberHelp"),
  status: word("find.statusHelp"),
};
const sortPicture: OwnIcon = {
  name: "sort",
  lines: "M5 3v10M2.7 10.7 5 13l2.3-2.3M11 13V3M8.7 5.3 11 3l2.3 2.3",
};

interface Around {
  readonly changed: () => void;
  readonly filter: (filter: FilterName) => void;
  readonly sort: (sorting: SortingName) => void;
  readonly markAllRead: () => void;
}

export function openFind({ changed, filter, sort: sortBy, markAllRead }: Around) {
  let used = sortingAtStart;
  const which = radioGroup({
    name: word("find.filter"),
    options: filters.map((value) => ({
      value,
      words: `${word(`find.${value}`)} `,
      help: word(`find.${value}Help`),
    })),
    now: filterAtStart,
    look: "small",
    choose: filter,
  });
  const markAll = quietButton(
    { words: word("find.markAllRead"), help: word("find.markAllReadHelp") },
    markAllRead,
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
  const sort = quietButton({ words: "", icon: sortPicture, name: word("find.sort") }, () => {
    openMenu(
      sort,
      word("find.sort"),
      orders.map((order) => ({
        words: word(`find.${order}`),
        ...(helpOfOrder[order] && { help: helpOfOrder[order] }),
        ...(order === used && { note: word("find.isUsed") }),
        choose: () => sortBy(order),
      })),
    );
  });
  sort.ariaHasPopup = "menu";
  return {
    filters: make("div", { class: "filters" }, which.node, markAll),
    keys: make("div", { class: "find" }, search, sort),
    wanted: (
      { filter, sorting, lastRead, settings }: View,
      opened: string | undefined,
    ): Wanted => ({
      filter,
      lastRead,
      opened,
      search: isUsable(settings.now, "search") ? search.value : "",
      sorting,
    }),
    show({ filter, sorting, lastRead }: View, known: readonly KnownComment[]): void {
      used = sorting;
      which.show(filter);
      for (const one of counted) {
        const count = known.filter((comment) => passes(one, comment, lastRead)).length;
        which.note(one, count > 0 ? String(count) : "");
      }
      markAll.hidden = filter !== "unread" || !known.some((one) => passes("unread", one, lastRead));
      sort.title = [word(`find.${sorting}`), helpOfOrder[sorting] ?? []].flat().join(": ");
      for (const control of [search, sort]) {
        control.disabled = known.length === 0;
      }
    },
  };
}
