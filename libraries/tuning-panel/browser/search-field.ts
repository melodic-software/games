import { button, icon, make, say, setLatched } from "@melodic-software/design-system";
import type { Spot } from "@melodic-software/tuning-values/value-store.ts";

import type { PanelPiece, PanelState } from "./panel-types.ts";
import { word } from "./strings.ts";

interface Given {
  readonly state: PanelState;
  readonly shortcut: string;
  readonly sought: () => void;
  readonly goToFirst: () => void;
}
export interface Finder extends PanelPiece {
  clear(): void;
  focus(): void;
  readonly words: string;
  /** Whether only some values are wanted, from everyone. */
  readonly isNarrowed: boolean;
  wants(spot: Spot): boolean;
}

/** Finds values of everyone by typing, or keeps only the changed ones. */
export function finder({ state, shortcut, sought, goToFirst }: Given): Finder {
  const { book } = state;
  let isOnlyModified = false;
  const input = make("input", {
    class: "field",
    type: "search",
    placeholder: word("values.find"),
    size: word("values.find").length,
    "aria-label": word("values.find"),
    title: word("values.findHelp"),
    autocomplete: "off",
    spellcheck: "false",
    oninput: () => sought(),
  });
  const changed = button(
    { words: word("values.onlyModified") },
    () => {
      isOnlyModified = !isOnlyModified;
      sought();
    },
    "small",
    "latch",
  );
  const count = make("span", { class: "figures" });
  changed.title = word("values.onlyModifiedHelp");
  changed.append(count);
  const clear = (): void => {
    input.value = "";
    isOnlyModified = false;
    sought();
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !input.value) {
      input.blur();
      return;
    }
    event.stopPropagation();
    if (event.key === "Escape") {
      clear();
    } else if (["Enter", "ArrowDown", "Tab"].includes(event.key) && !event.shiftKey) {
      event.preventDefault();
      goToFirst();
    }
  });
  return {
    node: make(
      "div",
      { class: "finder" },
      make("label", { class: "finder-field" }, icon("search"), input, make("kbd", {}, shortcut)),
      changed,
    ),
    clear,
    focus() {
      input.focus();
      input.select();
    },
    get words() {
      return input.value.trim();
    },
    get isNarrowed() {
      return input.value.trim() !== "" || isOnlyModified;
    },
    show(): void {
      const total = book.subjects.flatMap((subject) =>
        book.idsOf(subject, (spot) => book.isChanged(spot)),
      ).length;
      say(count, String(total));
      changed.hidden = total === 0 && !isOnlyModified;
      setLatched(changed, isOnlyModified);
    },
    wants(spot: Spot): boolean {
      const { label, group } = book.valueOf(spot);
      const text = `${book.titleOf(spot.subject)} ${label} ${group}`.toLowerCase();
      const isFound = input.value
        .toLowerCase()
        .split(/\s+/)
        .every((word) => text.includes(word));
      return isFound && (!isOnlyModified || book.isChanged(spot));
    },
  };
}
