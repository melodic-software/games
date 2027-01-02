import {
  type Box,
  cap,
  type HelpRow,
  type KeyAction,
  keepInside,
  lever,
  make,
  type PartsScreen,
  placeBeside,
  quietKey,
  say,
  setLatched,
  unitOf,
  windowBox,
} from "@melodic-software/design-system";
import { helpOf, readShort, type Values } from "@melodic-software/tuning-values/value.ts";
import {
  otherSlot,
  type Slot,
  type Spot,
  ValueBook,
} from "@melodic-software/tuning-values/value-store.ts";

import { compareTray } from "./compare-tray.ts";
import { historyBar } from "./history-bar.ts";
import { onOneValue, type PanelKeys, panelKeys, usualKeys } from "./keyboard-shortcuts.ts";
import type { PanelState, ShapedPart } from "./panel-types.ts";
import type { SetStore } from "./presets/preset-store.ts";
import { saveSheet } from "./presets/save-dialog.ts";
import { finder } from "./search-field.ts";
import { word } from "./strings.ts";
import { rowStyles } from "./value-editors/value-row.ts";
import { valueList } from "./value-list.ts";

const panelStyles = new URL("./panel.css", import.meta.url).href;

interface Given {
  readonly lists: readonly Values[];
  readonly changed: (values: Values) => void;
  readonly keys?: Partial<PanelKeys>;
  readonly store?: SetStore;
  readonly showBoth?: (subject: string, isOn: boolean) => void;
  readonly arranged?: () => void;
  readonly first?: HTMLElement;
  readonly room?: () => Box;
}
export interface ValuePanel {
  readonly node: HTMLElement;
  readonly keys: readonly KeyAction[];
  /** The keys of one value that has the keyboard, for the list of keys. */
  readonly also: readonly HelpRow[];
  readonly subject: string;
  /** Which of the two sets of that subject is in use. */
  readonly slot: Slot;
  readonly isOpen: boolean;
  /** Pixels that it covers at the right side. None while it stands beside a part. */
  readonly covers: number;
  open(): void;
  close(): void;
  turnTo(subject: string): void;
  /**
   * Shows only the values that shape one part, beside it when the panel was closed. The first box
   * is that part. The others should stay in view too.
   */
  showPart(part: ShapedPart, things: readonly [Box, ...Box[]]): void;
  use(subject: string, slot: Slot): void;
  valuesOf(subject: string, slot?: Slot): Values;
  /** Stops watching sizes and hands. The nodes stay where they are. */
  dispose(): void;
}

const cardGapInUnits = 1;
const mostHiddenShare = 0.2;

/** Changes any list of values while something runs. It never knows what they shape. */
export function openValuePanel(screen: PartsScreen, given: Given): ValuePanel {
  const { lists, changed, store, showBoth } = given;
  const { arranged = () => undefined, room = windowBox } = given;
  const keys = { ...usualKeys, ...given.keys };
  const book = new ValueBook(lists);
  screen.wear(panelStyles);
  screen.wear(rowStyles);
  const state: PanelState = { book, subject: book.subjects[0] ?? "", part: undefined };
  let isDocked = false;
  let isAside = false;
  let isComparing = false;
  let pointed: Spot | undefined;

  const find = finder({
    state,
    shortcut: keys.find,
    sought: () => {
      state.part = undefined;
      list.show();
      drawing.wish();
    },
    goToFirst: () => list.goToFirst(),
  });
  const list = valueList(
    { screen, state, find },
    {
      first: given.first,
      pointedAt(spot) {
        pointed = spot;
        explain();
      },
      goTo: goToFound,
    },
  );
  const tray = compareTray({ state, store, keys, showBoth: showBoth && standAside });
  const history = historyBar(book, (subject) => {
    if (!state.part || state.part.subject !== subject) {
      turnTo(subject);
    }
  });
  const title = make("h2", { class: "title" });
  const help = make("p", { class: "value-help" });
  const subjects = lever({
    name: word("values.whose"),
    options: book.subjects.map((subject) => ({ value: subject, words: book.titleOf(subject) })),
    now: state.subject,
    choose: (subject) => {
      find.clear();
      turnTo(subject);
    },
    look: "roomy",
  });
  const everything = cap(
    { words: word("values.all"), shortcut: keys.open.toUpperCase() },
    () => open(),
    "small",
  );
  const compare = cap(
    { words: word("sets.compare"), shortcut: keys.compare.toUpperCase() },
    toggleCompare,
    "small",
    "latch",
  );
  const sheet = store && saveSheet({ book, subjectNow: () => state.subject }, store);
  const save = cap(
    { words: word("save.save"), shortcut: word("key.control", { key: "S" }) },
    () => sheet?.open(),
    "small",
    "go",
  );
  const foot = make("div", { class: "panel-foot" }, everything, compare, sheet ? save : undefined);
  const node = make(
    "aside",
    { class: "value-panel panel takes-hands", "aria-label": word("values.title"), hidden: true },
    make(
      "header",
      {},
      title,
      quietKey(
        { words: "", icon: "close", shortcut: word("key.escape"), name: word("values.close") },
        close,
      ),
    ),
    book.subjects.length > 1 ? subjects.node : undefined,
    find.node,
    list.node,
    help,
    make("footer", {}, history.node, tray.node, foot),
  );
  screen.add(node);
  if (sheet) {
    screen.add(sheet.node);
  }

  const isOpen = (): boolean => !node.hidden;
  const isBeside = (): boolean => isOpen() && !isDocked && !isAside;
  const keepGrowingCardInside = (): void => {
    if (isBeside()) {
      keepInside(node, standing());
    }
  };
  const seen = new ResizeObserver(keepGrowingCardInside);
  seen.observe(node);
  const drawing = screen.drawing(show);
  const over = new AbortController();
  for (const kind of ["pointerup", "pointercancel", "keyup"]) {
    addEventListener(kind, () => isOpen() && drawing.wish(), {
      capture: true,
      signal: over.signal,
    });
  }
  const standing = () => ({ room: room(), gap: cardGapInUnits * unitOf(node) });

  function explain(): void {
    const isHere = pointed && (find.isNarrowed || pointed.subject === state.subject);
    if (!pointed || !isHere) {
      say(help, word("values.advice"));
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
        word("values.otherHas", { set: other, setting: readShort(value, book.other(pointed)) }),
      );
    }
    say(help, words.join(" "));
  }

  function show(): void {
    const { part, subject } = state;
    say(title, part?.title ?? word("values.title"));
    node.classList.toggle("of-part", part !== undefined);
    foot.classList.toggle("no-shortcuts", part !== undefined);
    for (const one of book.subjects) {
      const count = book.idsOf(one, (spot) => book.isChanged(spot)).length;
      subjects.note(one, count > 0 ? word("values.countChanged", { count }) : "");
    }
    subjects.show(subject);
    for (const piece of [find, list, history, tray]) {
      piece.show();
    }
    tray.node.hidden = !isComparing;
    setLatched(compare, isComparing);
    everything.hidden = part === undefined;
    save.disabled = !book.isUnsaved(subject);
    explain();
  }

  function turnTo(subject: string): void {
    if (subject !== state.subject) {
      tray.endBoth();
      state.subject = subject;
    }
    state.part = undefined;
    list.show();
    drawing.wish();
    arranged();
  }

  function goToSide(): void {
    node.classList.remove("beside");
    node.removeAttribute("style");
  }

  function standAside(subject: string, isOn: boolean): void {
    if (isOn && isBeside()) {
      isAside = true;
      goToSide();
      arranged();
    }
    showBoth?.(subject, isOn);
  }

  function open(): void {
    state.part = undefined;
    isDocked = true;
    goToSide();
    node.hidden = false;
    show();
    arranged();
  }

  function close(): void {
    tray.endBoth();
    isDocked = false;
    isAside = false;
    isComparing = false;
    state.part = undefined;
    node.hidden = true;
    find.clear();
    arranged();
  }

  function showPart(part: ShapedPart, things: readonly [Box, ...Box[]]): void {
    tray.endBoth();
    find.clear();
    state.part = part;
    state.subject = part.subject;
    pointed = undefined;
    node.hidden = false;
    show();
    if (isBeside()) {
      node.classList.add("beside");
      isAside = placeBeside(node, { ...standing(), things }) > mostHiddenShare;
      if (isAside) {
        goToSide();
      }
    }
    arranged();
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

  function goToFound(spot: Spot | undefined): void {
    find.clear();
    if (spot) {
      turnTo(spot.subject);
      list.hold(spot);
    }
  }

  function stepBack(): void {
    if (list.fold()) {
      return;
    }
    if (find.isNarrowed) {
      goToFound(list.held);
    } else if (isDocked && state.part) {
      open();
    } else {
      close();
    }
  }

  book.onChange((subject) => {
    changed(book.valuesOf(subject));
    if (isOpen()) {
      drawing.wish();
    }
  });

  function toggleBoth(): void {
    if (!isComparing) {
      toggleCompare();
    }
    tray.toggleBoth();
  }
  const actions = panelKeys(keys, {
    isOpen,
    openAll: () => (isDocked && !state.part ? close() : open()),
    find() {
      open();
      find.focus();
    },
    stepBack,
    goBy: history.goBy,
    save: sheet && (() => book.isUnsaved(state.subject) && sheet.open()),
    compare: toggleCompare,
    peek: tray.peek,
    both: showBoth && toggleBoth,
  });

  return {
    node,
    keys: actions,
    also: onOneValue,
    get subject() {
      return state.subject;
    },
    get slot() {
      return book.activeOf(state.subject);
    },
    get isOpen() {
      return isOpen();
    },
    get covers() {
      return isOpen() && !isBeside() ? innerWidth - node.getBoundingClientRect().left : 0;
    },
    open,
    close,
    turnTo,
    showPart,
    use(subject, slot) {
      book.activate(subject, slot);
    },
    valuesOf: (subject, slot) => book.valuesOf(subject, slot),
    dispose() {
      seen.disconnect();
      over.abort();
      subjects.dispose();
      list.dispose();
      history.dispose();
    },
  };
}
