import { make, say } from "@melodic-software/design-system";
import {
  type Row,
  type Setting,
  ValueBook,
  type Values,
  valueRow,
} from "@melodic-software/tuning-panel";

import { quietKey } from "./keys.ts";
import type { Desk } from "./slice.ts";
import { word } from "./strings.ts";

interface Given {
  readonly screen: Desk["screen"];
  readonly explain: HTMLElement;
  readonly set: (id: string, to: Setting) => void;
  readonly reset: (id: string) => void;
}

const withoutNow = ({ values, ...list }: Values): string =>
  JSON.stringify([list, Object.entries(values).map(([id, { now: _, ...value }]) => [id, value])]);

export function valueList({ screen, explain, set, reset }: Given) {
  const node = make("div", { class: "settings-list" });
  const unfolded = new Set<string>();
  let shown: Values | undefined;
  let rows: readonly Row[] = [];
  let book = new ValueBook([]);
  let isHearing = false;

  function change(): void {
    for (const { spot, show } of rows) {
      show();
      const next = book.now(spot);
      if (!isHearing && next !== shown?.values[spot.id]?.now) {
        set(spot.id, next);
      }
    }
  }
  function build(values: Values): void {
    const { subject } = values;
    book = new ValueBook([values]);
    book.reset = ({ id }) => reset(id);
    book.isDifferent = () => false;
    rows = Object.keys(values.values).map((id) =>
      valueRow(screen, { book, spot: { subject, id } }),
    );
    const groups = Map.groupBy(rows, ({ spot }) => book.valueOf(spot).group);
    node.replaceChildren(
      ...[...groups].flatMap(([group, ofGroup]) => {
        const nodes = ofGroup.map((row) => row.node);
        return group ? folded(group, nodes) : nodes;
      }),
    );
    for (const { node: row, spot } of rows) {
      const help = (): void => say(explain, book.valueOf(spot).help ?? "");
      row.addEventListener("pointermove", help);
      row.addEventListener("focusin", help);
    }
    book.onChange(change);
  }
  function folded(name: string, nodes: readonly HTMLElement[]): HTMLElement[] {
    const inside = make("div", { class: "settings-folded" }, ...nodes);
    const fold = quietKey(
      { words: name, icon: "down", class: "fold settings-fold", help: word("settings.foldHelp") },
      () => {
        unfolded[unfolded.has(name) ? "delete" : "add"](name);
        show();
      },
    );
    function show(): void {
      inside.hidden = !unfolded.has(name);
      fold.ariaExpanded = String(!inside.hidden);
    }
    show();
    return [fold, inside];
  }
  return {
    node,
    show(values: Values): void {
      const isBuilt = shown !== undefined && withoutNow(shown) === withoutNow(values);
      shown = values;
      isHearing = true;
      if (!isBuilt) {
        build(values);
      }
      for (const { spot } of rows) {
        const { now } = book.valueOf(spot);
        book.set(spot, values.values[spot.id]?.now ?? now);
        book.settle();
      }
      change();
      isHearing = false;
    },
  };
}
