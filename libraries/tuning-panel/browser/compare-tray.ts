import { button, make, openMenu, say, setLatched, setWords } from "@melodic-software/design-system";
import {
  otherSlot,
  type Slot,
  settingsIn,
  titleOfPreset,
} from "@melodic-software/tuning-values/value-store.ts";

import type { PanelPiece, PanelState } from "./panel-types.ts";
import type { Preset, PresetStore } from "./presets/preset-store.ts";
import { word } from "./strings.ts";

interface Given {
  readonly state: PanelState;
  readonly store: Pick<PresetStore, "list"> | undefined;
  readonly keys: { readonly other: string; readonly both: string };
  readonly showBoth: ((subject: string, isOn: boolean) => void) | undefined;
}
export interface CompareTray extends PanelPiece {
  /** Shows the other one for as long as this is on. */
  peek(isHeld: boolean): void;
  /** Whose other slot is shown while a key is held. */
  readonly peekedSubject: string | undefined;
  toggleBoth(): void;
  endBoth(): void;
}
const slots: readonly Slot[] = ["A", "B"];

/** The values in the slots A and B. One is in use, the other waits to be compared. */
export function compareTray({ state, store, keys, showBoth }: Given): CompareTray {
  const { book } = state;
  let bothOf: string | undefined;
  let beforePeek: { readonly subject: string; readonly slot: Slot } | undefined;

  async function savedPresets(subject: string): Promise<readonly Preset[] | undefined> {
    try {
      return (await store?.list(subject)) ?? [];
    } catch {
      return undefined;
    }
  }
  async function offerPresets(slot: Slot, beside: HTMLElement): Promise<void> {
    const { subject } = state;
    const put = (load: () => void) => () => {
      const inUse = book.activeOf(subject);
      book.activate(subject, slot);
      load();
      book.activate(subject, inUse);
    };
    const saved = await savedPresets(subject);
    openMenu(beside, slot, [
      {
        words: titleOfPreset(),
        note: word("compare.asItBegan"),
        choose: put(() => book.loadStart(subject)),
      },
      ...(saved?.map(({ name, values }) => ({
        words: name,
        note: word("presets.saved"),
        choose: put(() => book.load(subject, { name, settings: settingsIn(values) })),
      })) ?? [{ words: word("presets.notRead"), choose: () => undefined }]),
    ]);
  }

  const rows = slots.map((slot) => {
    const name = make("span", { class: "slot-name" });
    const edited = make("span", { class: "slot-edited" }, word("compare.edited"));
    const use = button({ words: "" }, () => book.activate(state.subject, slot), "small");
    use.classList.add("slot", `slot-${slot.toLowerCase()}`);
    use.append(
      make("b", { class: "badge" }, slot),
      make("span", { class: "slot-words" }, name, edited),
    );
    const more = button(
      { words: "", icon: "down", name: word("compare.putAnother", { slot }) },
      () => void offerPresets(slot, more),
      "small",
    );
    more.classList.add("slot-more");
    more.setAttribute("aria-haspopup", "menu");
    return { slot, name, edited, use, row: make("div", { class: "slot-row" }, use, more) };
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
    { words: word("compare.hold", { slot: otherSlot.A }), shortcut: keys.other.toUpperCase() },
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
    { words: word("compare.copyTo", { slot: otherSlot.A }) },
    () => book.copyToOther(state.subject),
    "small",
  );
  copy.title = word("compare.copyHelp");
  const both = button(
    { words: word("compare.sideBySide"), shortcut: keys.both.toUpperCase() },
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
  const same = make("p", { class: "compare-same", role: "status" });

  return {
    node: make(
      "div",
      { class: "compare-tray", role: "group", "aria-label": word("compare.two") },
      same,
      make("div", { class: "slots" }, ...rows.map(({ row }) => row)),
      make("div", { class: "compare-keys" }, look, showBoth ? both : undefined, copy),
    ),
    peek,
    get peekedSubject() {
      return beforePeek?.subject;
    },
    toggleBoth,
    endBoth,
    show(): void {
      const { subject } = state;
      const active = book.activeOf(subject);
      for (const { slot, name, edited, use } of rows) {
        const own = book.nameOf(subject, slot);
        const called = titleOfPreset(own);
        name.classList.toggle("slot-start", own === "");
        name.translate = own === "";
        setLatched(use, slot === active);
        say(name, called);
        use.title = called;
        edited.hidden = !book.isUnsaved(subject, slot);
      }
      const isSame = book.idsOf(subject, (spot) => book.isDifferent(spot)).length === 0;
      if (!beforePeek) {
        setWords(look, word("compare.hold", { slot: otherSlot[active] }));
        setWords(copy, word("compare.copyTo", { slot: otherSlot[active] }));
        say(same, isSame ? word("compare.same", { slot: active }) : "");
        same.hidden = !isSame;
      }
      look.disabled = isSame && !beforePeek;
      copy.disabled = isSame;
    },
  };
}
