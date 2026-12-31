import { lever, make, type OwnIcon, openMenu } from "@melodic-software/design-system";

import type { Counts, FilterName, SortingName, Wanted } from "#core/comment-list.ts";

import { quietKey } from "../../keys.ts";
import { word } from "../../strings.ts";

const filters = ["open", "done", "all"] as const satisfies readonly FilterName[];
const orders = ["number", "newest", "agent"] as const satisfies readonly SortingName[];
const sortPicture: OwnIcon = {
  name: "sort",
  lines: "M5 3v10M2.7 10.7 5 13l2.3-2.3M11 13V3M8.7 5.3 11 3l2.3 2.3",
};

export function openFind({ isAnswered }: { readonly isAnswered: boolean }, changed: () => void) {
  let wanted: Wanted = { filter: isAnswered ? "open" : "all", search: "", sorting: "number" };
  function want(change: Partial<Wanted>): void {
    wanted = { ...wanted, ...change };
    changed();
  }
  const which = lever({
    name: word("find.which"),
    options: filters.map((value) => ({
      value,
      words: word(`find.${value}`),
      help: word(`find.${value}Help`),
    })),
    now: wanted.filter,
    look: "small",
    choose: (filter) => want({ filter }),
  });
  const search = make("input", {
    type: "search",
    class: "search",
    placeholder: word("find.search"),
    "aria-label": word("find.searchName"),
    title: word("find.searchHelp"),
    oninput: () => want({ search: search.value }),
  });
  const sort = quietKey({ words: "", icon: sortPicture, name: word("find.sort") }, () => {
    openMenu(
      sort,
      word("find.sort"),
      orders.map((sorting) => ({
        words: word(`find.${sorting}`),
        ...(sorting === wanted.sorting && { note: word("find.isUsed") }),
        choose: () => want({ sorting }),
      })),
    );
  });
  sort.ariaHasPopup = "menu";
  return {
    node: make("div", { class: "find" }, isAnswered ? which.node : undefined, search, sort),
    wanted: () => wanted,
    show(counts: Counts): void {
      sort.title = `${word("find.sort")}: ${word(`find.${wanted.sorting}`)}\n${word(`find.${wanted.sorting}Help`)}`;
      for (const filter of filters) {
        which.note(filter, counts[filter] === 0 ? "" : String(counts[filter]));
      }
    },
  };
}
