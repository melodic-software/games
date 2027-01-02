import {
  button,
  type KeyAction,
  make,
  type PartsScreen,
  say,
  setLatched,
} from "@melodic-software/design-system";
import { helpOf, readShort, type Values } from "@melodic-software/tuning-values/value.ts";
import { otherSlot, type Spot, ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import { type CompareTray, compareTray } from "./compare-tray.ts";
import { findKey, keysOfSlots, type PanelKeys, usualKeys } from "./keyboard-shortcuts.ts";
import type { PanelState } from "./panel-types.ts";
import type { PresetStore } from "./presets/preset-store.ts";
import { type Finder, finder } from "./search-field.ts";
import { word } from "./strings.ts";
import { rowStyles } from "./value-editors/value-row.ts";
import { type ValueList, valueList } from "./value-list.ts";

const panelStyles = new URL("./panel.css", import.meta.url).href;

interface Given {
  readonly lists: readonly Values[];
  readonly changed: (values: Values) => void;
  readonly peeked?: (values: Values | undefined) => void;
  readonly wish: () => void;
  readonly goTo?: (spot: Spot) => void;
  readonly keys?: Partial<PanelKeys>;
  readonly store?: Pick<PresetStore, "list"> | undefined;
  readonly showBoth?: ((subject: string, isOn: boolean) => void) | undefined;
  readonly first?: HTMLElement | undefined;
  readonly startsOpen?: (group: string) => boolean;
  readonly advice?: string;
}
export interface ValueEditor {
  readonly state: PanelState;
  readonly find: Finder;
  readonly list: ValueList;
  readonly tray: CompareTray;
  readonly help: HTMLElement;
  readonly compare: HTMLButtonElement;
  readonly isComparing: boolean;
  readonly keys: readonly KeyAction[];
  toggleCompare(): void;
  endCompare(): void;
  toggleBoth(): void;
  pointAt(spot: Spot | undefined): void;
  stepBack(): boolean;
  follow(values: Values, name?: string): void;
  show(): void;
}

export function valueEditor(screen: Pick<PartsScreen, "wear">, given: Given): ValueEditor {
  const { lists, changed, peeked, wish, store, showBoth, first } = given;
  const { goTo = holdAgain, startsOpen = () => true, advice = word("values.advice") } = given;
  const keys = { ...usualKeys, ...given.keys };
  const book = new ValueBook(lists);
  screen.wear(panelStyles);
  screen.wear(rowStyles);
  const state: PanelState = { book, subject: book.subjects[0] ?? "", part: undefined };
  let isComparing = false;
  let hasPeeked = false;
  let pointed: Spot | undefined;

  const find = finder({
    state,
    shortcut: keys.find,
    sought: () => {
      state.part = undefined;
      list.show();
      wish();
    },
    goToFirst: () => list.goToFirst(),
  });
  const list = valueList({ screen, state, find }, { first, goTo, startsOpen, pointedAt: pointAt });
  const tray = compareTray({ state, store, keys, showBoth });
  const help = make("p", { class: "value-help" });
  const compare = button(
    { words: word("compare.title"), shortcut: keys.compare.toUpperCase() },
    toggleCompare,
    "small",
    "latch",
  );

  compare.title = word("compare.two");

  function holdAgain(spot: Spot): void {
    if (spot.subject !== state.subject) {
      tray.endBoth();
      state.subject = spot.subject;
    }
    find.clear();
    list.hold(spot);
  }
  function pointAt(spot: Spot | undefined): void {
    pointed = spot;
    explain();
  }
  function explain(): void {
    const isHere = pointed && (find.isNarrowed || pointed.subject === state.subject);
    if (!pointed || !isHere) {
      say(help, advice);
      return;
    }
    const value = book.valueOf(pointed);
    const words = [`${value.label}.`, helpOf(value)];
    if (book.isChanged(pointed)) {
      words.push(word("values.itWas", { setting: readShort(value, value.start) }));
    }
    if (isComparing && book.isDifferent(pointed)) {
      const other = otherSlot[book.activeOf(pointed.subject)];
      words.push(
        word("values.otherHas", { slot: other, setting: readShort(value, book.other(pointed)) }),
      );
    }
    say(help, words.join(" "));
  }
  function show(): void {
    for (const piece of isComparing ? [find, list, tray] : [find, list]) {
      piece.show();
    }
    tray.node.hidden = !isComparing;
    setLatched(compare, isComparing);
    explain();
  }
  function endCompare(): void {
    isComparing = false;
    tray.endBoth();
    tray.node.hidden = true;
    setLatched(compare, false);
  }
  function toggleCompare(): void {
    isComparing = !isComparing;
    if (!isComparing) {
      tray.endBoth();
    }
    show();
    if (isComparing) {
      list.bringIn((spot) => book.isDifferent(spot));
    }
  }
  function toggleBoth(): void {
    if (!isComparing) {
      toggleCompare();
    }
    tray.toggleBoth();
  }

  tray.node.hidden = true;
  explain();
  book.onChange((subject) => {
    const values = book.valuesOf(subject);
    if (peeked && tray.peekedSubject === subject) {
      hasPeeked = true;
      peeked(values);
    } else {
      if (hasPeeked && !tray.peekedSubject) {
        hasPeeked = false;
        peeked?.(undefined);
      }
      changed(values);
    }
    wish();
  });

  return {
    state,
    find,
    list,
    tray,
    help,
    compare,
    keys: [
      findKey(keys, find.focus),
      ...keysOfSlots(keys, {
        compare: toggleCompare,
        peek: tray.peek,
        both: showBoth && toggleBoth,
      }),
    ],
    get isComparing() {
      return isComparing;
    },
    toggleCompare,
    endCompare,
    toggleBoth,
    pointAt,
    stepBack() {
      if (list.fold()) {
        return true;
      }
      const { isNarrowed } = find;
      if (isNarrowed) {
        const { held } = list;
        if (held) {
          goTo(held);
        } else {
          find.clear();
        }
      }
      return isNarrowed;
    },
    follow(values, name) {
      tray.peek(false);
      book.follow(values, name);
    },
    show,
  };
}
