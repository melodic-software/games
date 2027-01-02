import { button, make, type PartsScreen, say, softEnd } from "@melodic-software/design-system";
import type { Spot } from "@melodic-software/tuning-values/value-store.ts";

import type { PanelPiece, PanelState } from "./panel-types.ts";
import type { Finder } from "./search-field.ts";
import { word } from "./strings.ts";
import { type Row, rowStop } from "./value-editors/value-row.ts";
import { type Group, groupsOf } from "./value-group.ts";

interface Around {
  readonly screen: Pick<PartsScreen, "wear">;
  readonly state: PanelState;
  readonly find: Finder;
}
interface Given {
  readonly pointedAt: (spot: Spot) => void;
  readonly goTo: (spot: Spot) => void;
  readonly first: HTMLElement | undefined;
  readonly startsOpen: (group: string) => boolean;
}
interface Found {
  readonly subject: string;
  readonly way: HTMLElement;
  readonly name: HTMLElement;
  readonly none: HTMLElement;
}
export interface ValueList extends PanelPiece {
  dispose(): void;
  goToFirst(): void;
  readonly held: Spot | undefined;
  hold(spot: Spot): void;
  fold(): boolean;
  bringIn(isMeant: (spot: Spot) => boolean): void;
}

/** Every value of one subject in its groups, or only those that were asked for. */
export function valueList(
  { screen, state, find }: Around,
  { pointedAt, goTo, first, startsOpen }: Given,
): ValueList {
  const { book } = state;
  const known = new Map<string, readonly Group[]>();
  const words = make("p");
  const empty = make(
    "div",
    { class: "list-empty", hidden: true },
    words,
    button(
      { words: word("values.showAll"), shortcut: word("key.escape") },
      () => find.clear(),
      "small",
    ),
  );
  const node = make("div", { class: "value-list" });
  const dispose = softEnd(node);
  function wayTo(subject: string): HTMLElement {
    const go = (): void => {
      const [spot] = foundOf(subject);
      if (spot) {
        goTo(spot);
      }
    };
    return button(
      {
        words: word("values.goThere"),
        name: word("values.goTo", { subject: book.titleOf(subject) }),
      },
      go,
      "small",
    );
  }
  const found: readonly Found[] = book.subjects.map((subject) => {
    const title = book.titleOf(subject);
    const way = wayTo(subject);
    return {
      subject,
      way,
      name: make("div", { class: "list-owner" }, make("h3", {}, title), way),
      none: make("p", { class: "list-none" }, word("values.nothingFor", { subject: title })),
    };
  });
  let kept: ReadonlySet<Row> | undefined;
  let laidOut = "";

  function groups(subject: string): readonly Group[] {
    const ready = known.get(subject) ?? groupsOf({ screen, book, startsOpen }, subject);
    known.set(subject, ready);
    return ready;
  }
  const foundOf = (subject: string): Spot[] =>
    (known.get(subject) ?? [])
      .flatMap(({ rows }) => rows)
      .filter((row) => kept?.has(row))
      .map(({ spot }) => spot);
  const rowsHere = (): Row[] =>
    subjectsHere()
      .flatMap(groups)
      .flatMap(({ rows }) => rows);
  const groupOf = (row: Row): Group | undefined =>
    groups(row.spot.subject).find(({ rows }) => rows.includes(row));
  const subjectsHere = (): readonly string[] =>
    find.isNarrowed && !state.part
      ? [state.subject, ...book.subjects.filter((one) => one !== state.subject)]
      : [state.subject];

  function unfold(row: Row): void {
    const group = groupOf(row);
    if (group && !group.isOpen) {
      group.isOpen = true;
      group.show(kept);
    }
  }

  const isInUse = (row: Row): boolean =>
    kept?.has(row) === true && row.node.querySelector(".held, :focus-visible") !== null;

  function choose(): ReadonlySet<Row> | undefined {
    const { part } = state;
    if (part) {
      return new Set(rowsHere().filter(({ spot }) => part.ids.includes(spot.id)));
    }
    return find.isNarrowed
      ? new Set(rowsHere().filter((row) => find.wants(row.spot) || isInUse(row)))
      : undefined;
  }

  function layOut(): void {
    const here = subjectsHere();
    const now = `${here.join()} ${state.part?.title ?? ""}`;
    if (now !== laidOut) {
      laidOut = now;
      const lists = here.flatMap((subject) => {
        const own = found.find((one) => one.subject === subject);
        const names = own && here.length > 1 ? [own.name, own.none] : [];
        return [...names, ...groups(subject).map((group) => group.node)];
      });
      node.replaceChildren(...(first ? [first] : []), ...lists, empty);
      node.scrollTop = 0;
    }
  }

  function show(): void {
    kept = choose();
    layOut();
    for (const group of subjectsHere().flatMap(groups)) {
      group.show(kept);
    }
    for (const { subject, way, name, none } of found) {
      const isFound = foundOf(subject).length > 0;
      name.hidden = !isFound;
      way.hidden = subject === state.subject;
      none.hidden = isFound || subject !== state.subject || kept?.size === 0;
    }
    if (first) {
      first.hidden = kept !== undefined;
    }
    empty.hidden = kept === undefined || kept.size > 0;
    say(
      words,
      find.words ? word("values.notFound", { words: find.words }) : word("values.noneModified"),
    );
  }

  const rowAt = (target: EventTarget | null): Row | undefined => {
    const near = target instanceof Element ? target.closest(".row") : null;
    return near ? rowsHere().find((one) => one.node === near) : undefined;
  };
  for (const kind of ["pointerover", "focusin"]) {
    node.addEventListener(kind, ({ target }) => {
      const row = rowAt(target);
      if (row) {
        pointedAt(row.spot);
      }
    });
  }

  return {
    node,
    dispose,
    show,
    goToFirst() {
      const row = rowsHere().find((one) => kept?.has(one) ?? true);
      const group = row && groupOf(row);
      const isFolded = kept === undefined && group?.isOpen === false;
      (isFolded
        ? group.node.querySelector<HTMLElement>(".group-head")
        : row?.node.querySelector<HTMLElement>(rowStop)
      )?.focus();
    },
    get held() {
      return rowAt(node.querySelector(":focus"))?.spot;
    },
    hold({ subject, id }) {
      const row = rowsHere().find(({ spot }) => spot.subject === subject && spot.id === id);
      if (row) {
        unfold(row);
        row.node.querySelector<HTMLElement>(rowStop)?.focus({ preventScroll: true });
        row.node.scrollIntoView({ block: "center" });
      }
    },
    fold: () => rowsHere().some((row) => !row.node.hidden && row.fold()),
    bringIn(isMeant) {
      const row = rowsHere().find((one) => !one.node.hidden && isMeant(one.spot));
      if (row) {
        unfold(row);
        row.node.scrollIntoView({ block: "nearest" });
      }
    },
  };
}
