import { icon, make, type PartsScreen, say } from "@melodic-software/screen-parts";

import { isShare } from "../book/value.ts";
import type { ValueBook } from "../book/value-book.ts";
import { type Row, valueRow } from "../rows/value-row.ts";
import { word } from "../words/own.ts";

export interface Group {
  readonly node: HTMLElement;
  readonly rows: readonly Row[];
  isOpen: boolean;
  /** Shows these rows, or all of them. */
  show(wanted: ReadonlySet<Row> | undefined): void;
}

const enoughToSayOnce = 3;

function sharedUnit(book: ValueBook, rows: readonly Row[]): string {
  const numbers = rows
    .map(({ spot }) => book.valueOf(spot))
    .filter(({ kind }) => kind === "number");
  const units = new Set(numbers.map(({ unit = "" }) => unit));
  const [first] = numbers;
  const isSaid = units.size === 1 && numbers.length >= enoughToSayOnce && first && isShare(first);
  return isSaid ? (first.unit ?? "") : "";
}

function valueGroup(book: ValueBook, name: string, rows: readonly Row[]): Group {
  const title = make("span", { class: "group-name" }, name);
  const unit = make("span", { class: "group-unit" });
  const changed = make("span", { class: "group-changed" });
  const head = make(
    "button",
    { type: "button", class: "group-head" },
    icon("down"),
    title,
    unit,
    changed,
  );
  const node = make(
    "section",
    { class: "group" },
    head,
    make("div", {}, ...rows.map((row) => row.node)),
  );
  let last: ReadonlySet<Row> | undefined;
  const group: Group = {
    node,
    rows,
    isOpen: true,
    show(wanted) {
      last = wanted;
      const isUnfolded = group.isOpen || wanted !== undefined;
      const seen = rows.filter((row) => wanted?.has(row) ?? true);
      const count = rows.filter(({ spot }) => book.isChanged(spot)).length;
      node.hidden = seen.length === 0;
      node.classList.toggle("folded", !isUnfolded);
      head.setAttribute("aria-expanded", String(isUnfolded));
      say(unit, sharedUnit(book, seen));
      say(changed, count > 0 ? word("values.countChanged", { count }) : "");
      for (const row of rows) {
        row.node.hidden = !seen.includes(row);
      }
      if (isUnfolded) {
        for (const row of seen) {
          row.show();
        }
      }
    },
  };
  head.addEventListener("click", () => {
    group.isOpen = !group.isOpen;
    group.show(last);
  });
  return group;
}

/** All values of one subject, in the groups its file names. */
export function groupsOf(screen: PartsScreen, book: ValueBook, subject: string): readonly Group[] {
  const named = new Map<string, Row[]>();
  for (const id of book.idsOf(subject)) {
    const { group } = book.valueOf({ subject, id });
    named.set(group, [
      ...(named.get(group) ?? []),
      valueRow(screen, { book, spot: { subject, id } }),
    ]);
  }
  return [...named].map(([name, rows]) => valueGroup(book, name, rows));
}
