import { button, make, openMenu, say, setLatched, setWords } from "@melodic-software/design-system";
import {
  otherSlot,
  type Slot,
  settingsIn,
  titleOfSet,
} from "@melodic-software/tuning-values/value-store.ts";

import type { PanelPiece, PanelState } from "./panel-types.ts";
import type { SavedSet, SetStore } from "./presets/preset-store.ts";
import { word } from "./strings.ts";

interface Given {
  readonly state: PanelState;
  readonly store: Pick<SetStore, "list"> | undefined;
  readonly keys: { readonly other: string; readonly both: string };
  readonly showBoth: ((subject: string, isOn: boolean) => void) | undefined;
}
export interface CompareTray extends PanelPiece {
  /** Shows the other set for as long as this is on. */
  peek(isHeld: boolean): void;
  readonly isPeeking: boolean;
  toggleBoth(): void;
  endBoth(): void;
}
const slots: readonly Slot[] = ["A", "B"];

/** Two sets of values in two slots. One is in use, the other waits to be compared. */
export function compareTray({ state, store, keys, showBoth }: Given): CompareTray {
  const { book } = state;
  let bothOf: string | undefined;
  let beforePeek: { readonly subject: string; readonly slot: Slot } | undefined;

  async function savedSets(subject: string): Promise<readonly SavedSet[] | undefined> {
    try {
      return (await store?.list(subject)) ?? [];
    } catch {
      return undefined;
    }
  }
  async function offerSets(slot: Slot, beside: HTMLElement): Promise<void> {
    const { subject } = state;
    const put = (load: () => void) => () => {
      const inUse = book.activeOf(subject);
      book.activate(subject, slot);
      load();
      book.activate(subject, inUse);
    };
    const saved = await savedSets(subject);
    openMenu(beside, word("sets.set", { set: slot }), [
      {
        words: titleOfSet(),
        note: word("sets.asItBegan"),
        choose: put(() => book.loadStart(subject)),
      },
      ...(saved?.map(({ name, values }) => ({
        words: name,
        note: word("sets.saved"),
        choose: put(() => book.load(subject, { name, settings: settingsIn(values) })),
      })) ?? [{ words: word("sets.notRead"), choose: () => undefined }]),
    ]);
  }

  const rows = slots.map((slot) => {
    const name = make("span", { class: "set-name" });
    const edited = make("span", { class: "set-edited" }, word("sets.edited"));
    const use = button({ words: "" }, () => book.activate(state.subject, slot), "small");
    use.classList.add("set", `set-${slot.toLowerCase()}`);
    use.append(
      make("b", { class: "badge" }, slot),
      make("span", { class: "set-words" }, name, edited),
    );
    const more = button(
      { words: "", icon: "down", name: word("sets.putAnother", { set: slot }) },
      () => void offerSets(slot, more),
      "small",
    );
    more.classList.add("set-more");
    more.setAttribute("aria-haspopup", "menu");
    return { slot, name, edited, use, row: make("div", { class: "set-slot" }, use, more) };
  });

  function peek(isHeld: boolean): void {
    if (isHeld === (beforePeek !== undefined)) {
      return;
    }
    look.classList.toggle("down", isHeld);
    if (beforePeek) {
      const { subject, slot } = beforePeek;
      beforePeek = undefined;
      book.activate(subject, slot);
    } else {
      const { subject } = state;
      beforePeek = { subject, slot: book.activeOf(subject) };
      book.activate(subject, otherSlot[beforePeek.slot]);
    }
  }
  const look = button(
    { words: word("sets.hold", { set: otherSlot.A }), shortcut: keys.other.toUpperCase() },
    () => undefined,
    "small",
  );
  look.title = word("press.other");
  look.addEventListener("pointerdown", () => {
    peek(true);
    const letGo = (): void => {
      removeEventListener("pointerup", letGo, true);
      removeEventListener("pointercancel", letGo, true);
      peek(false);
    };
    addEventListener("pointerup", letGo, true);
    addEventListener("pointercancel", letGo, true);
  });
  look.addEventListener("keydown", ({ key }) => {
    if (key === " " || key === "Enter") {
      peek(true);
    }
  });
  look.addEventListener("keyup", () => peek(false));
  look.addEventListener("blur", () => peek(false));

  const copy = button(
    { words: word("sets.copyTo", { set: otherSlot.A }) },
    () => book.copyToOther(state.subject),
    "small",
  );
  copy.title = word("sets.copyHelp");
  const both = button(
    { words: word("sets.sideBySide"), shortcut: keys.both.toUpperCase() },
    toggleBoth,
    "small",
    "latch",
  );

  function toggleBoth(): void {
    if (bothOf) {
      endBoth();
    } else if (showBoth) {
      bothOf = state.subject;
      showBoth(bothOf, true);
    }
    setLatched(both, bothOf !== undefined);
  }
  function endBoth(): void {
    if (bothOf) {
      showBoth?.(bothOf, false);
      bothOf = undefined;
      setLatched(both, false);
    }
  }
  setLatched(both, false);
  const same = make("p", { class: "sets-same", role: "status" });

  return {
    node: make(
      "div",
      { class: "sets", role: "group", "aria-label": word("sets.compareTwo") },
      same,
      make("div", { class: "set-slots" }, ...rows.map(({ row }) => row)),
      make("div", { class: "set-keys" }, look, showBoth ? both : undefined, copy),
    ),
    peek,
    get isPeeking() {
      return beforePeek !== undefined;
    },
    toggleBoth,
    endBoth,
    show(): void {
      const { subject } = state;
      const active = book.activeOf(subject);
      for (const { slot, name, edited, use } of rows) {
        const own = book.nameOf(subject, slot);
        const called = titleOfSet(own);
        name.classList.toggle("set-start", own === "");
        name.translate = own === "";
        setLatched(use, slot === active);
        say(name, called);
        use.title = called;
        edited.hidden = !book.isUnsaved(subject, slot);
      }
      const isSame = book.idsOf(subject, (spot) => book.isDifferent(spot)).length === 0;
      if (!beforePeek) {
        setWords(look, word("sets.hold", { set: otherSlot[active] }));
        setWords(copy, word("sets.copyTo", { set: otherSlot[active] }));
        say(same, isSame ? word("sets.same", { set: active }) : "");
        same.hidden = !isSame;
      }
      look.disabled = isSame && !beforePeek;
      copy.disabled = isSame;
    },
  };
}
