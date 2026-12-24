import { cap, make, type PartsScreen, say, softEnd } from "@melodic-software/screen-parts";

import type { Spot } from "../book/value-book.ts";
import { type Row, rowStop } from "../rows/value-row.ts";
import { word } from "../words/own.ts";
import type { Finder } from "./finder.ts";
import type { PanelPiece, PanelState } from "./panel-parts.ts";
import { type Group, groupsOf } from "./value-group.ts";

interface Around {
  readonly screen: PartsScreen;
  readonly state: PanelState;
  readonly find: Finder;
}
interface Given {
  readonly pointedAt: (spot: Spot) => void;
  readonly goTo: (spot: Spot) => void;
  readonly first: HTMLElement | undefined;
}
interface Found {
  readonly subject: string;
  readonly name: HTMLElement;
  readonly none: HTMLElement;
}
interface ValueList extends PanelPiece {
  seek(): void;
  goToFirst(): void;
  readonly held: Spot | undefined;
  hold(spot: Spot): void;
  fold(): boolean;
  bringIn(isMeant: (spot: Spot) => boolean): void;
}

/** Every value of one subject in its groups, or only those that were asked for. */
export function valueList(
  { screen, state, find }: Around,
  { pointedAt, goTo, first }: Given,
): ValueList {
  const { book } = state;
  const known = new Map<string, readonly Group[]>();
  const words = make("p");
  const empty = make(
    "div",
    { class: "list-empty", hidden: true },
    words,
    cap(
      { words: word("values.showAll"), shortcut: word("key.escape") },
      () => find.clear(),
      "small",
    ),
  );
  const node = make("div", { class: "value-list" });
  softEnd(node);
  const ways = new Map<string, HTMLElement>();
  function wayTo(subject: string): HTMLElement {
    const go = (): void => {
      const [spot] = foundOf(subject);
      if (spot) {
        goTo(spot);
      }
    };
    const way = cap(
      {
        words: word("values.goThere"),
        name: word("values.goTo", { subject: book.titleOf(subject) }),
      },
      go,
      "small",
    );
    ways.set(subject, way);
    return way;
  }
  const found: readonly Found[] = book.subjects.map((subject) => ({
    subject,
    name: make(
      "div",
      { class: "list-owner" },
      make("h3", {}, book.titleOf(subject)),
      wayTo(subject),
    ),
    none: make(
      "p",
      { class: "list-none" },
      word("values.nothingFor", { subject: book.titleOf(subject) }),
    ),
  }));
  let kept: ReadonlySet<Row> | undefined;
  let laidOut = "";

  function groups(subject: string): readonly Group[] {
    const ready = known.get(subject) ?? groupsOf(screen, book, subject);
    known.set(subject, ready);
    return ready;
  }
  const foundOf = (subject: string): Spot[] =>
    groups(subject)
      .flatMap(({ rows }) => rows)
      .filter((row) => kept?.has(row))
      .map(({ spot }) => spot);
  const rowsHere = (): Row[] =>
    subjectsHere()
      .flatMap(groups)
      .flatMap(({ rows }) => rows);
  const subjectsHere = (): readonly string[] =>
    find.isNarrowed && !state.part
      ? [state.subject, ...book.subjects.filter((one) => one !== state.subject)]
      : [state.subject];

  function choose(): ReadonlySet<Row> | undefined {
    const { part } = state;
    if (part) {
      return new Set(rowsHere().filter(({ spot }) => part.ids.includes(spot.id)));
    }
    return find.isNarrowed ? new Set(rowsHere().filter(({ spot }) => find.wants(spot))) : undefined;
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
    layOut();
    for (const group of subjectsHere().flatMap(groups)) {
      group.show(kept);
    }
    for (const { subject, name, none } of found) {
      const isFound = foundOf(subject).length > 0;
      name.hidden = !isFound;
      ways.get(subject)?.toggleAttribute("hidden", subject === state.subject);
      none.hidden = isFound || subject !== state.subject || kept?.size === 0;
    }
    if (first) {
      first.hidden = kept !== undefined;
    }
    empty.hidden = kept === undefined || kept.size > 0;
    say(
      words,
      find.words ? word("values.notFound", { words: find.words }) : word("values.noneChanged"),
    );
  }

  const rowAt = (target: EventTarget | null): Row | undefined =>
    target instanceof Element
      ? rowsHere().find((one) => one.node === target.closest(".row"))
      : undefined;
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
    show,
    seek() {
      kept = choose();
      show();
    },
    goToFirst() {
      const row = rowsHere().find((one) => kept?.has(one) ?? true);
      row?.node.querySelector<HTMLElement>(rowStop)?.focus();
    },
    get held() {
      return rowAt(node.querySelector(":focus"))?.spot;
    },
    hold({ subject, id }) {
      const row = rowsHere().find(({ spot }) => spot.subject === subject && spot.id === id);
      row?.node.querySelector<HTMLElement>(rowStop)?.focus({ preventScroll: true });
      row?.node.scrollIntoView({ block: "center" });
    },
    fold: () => rowsHere().some((row) => !row.node.hidden && row.fold()),
    bringIn(isMeant) {
      const row = rowsHere().find((one) => !one.node.hidden && isMeant(one.spot));
      row?.node.scrollIntoView({ block: "nearest" });
    },
  };
}
