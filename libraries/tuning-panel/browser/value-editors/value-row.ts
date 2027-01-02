import { icon, make, type PartsScreen } from "@melodic-software/design-system";
import { digits, readSetting, type Value } from "@melodic-software/tuning-values/value.ts";
import {
  otherSlot,
  type Spot,
  type ValueBook,
} from "@melodic-software/tuning-values/value-store.ts";

import { word } from "../strings.ts";
import { choiceControl } from "./choice-control.ts";
import { colorControl } from "./color-control.ts";
import type { Control } from "./control.ts";
import { numberControl } from "./number-control.ts";

export interface Row {
  readonly node: HTMLElement;
  readonly spot: Spot;
  show(): void;
  /** Folds what its control had opened. Says whether there was anything to fold. */
  fold(): boolean;
}

/** Where the keyboard goes when it comes to a row. */
export const rowStop = "[tabindex='0'], button:not(.row-back)";

function controlFor(book: ValueBook, spot: Spot): Control {
  const { kind } = book.valueOf(spot);
  if (kind === "number") {
    return numberControl(book, spot);
  }
  return kind === "color" ? colorControl(book, spot) : choiceControl(book, spot);
}

const lettersBesideOldNumber = 24;

const oldNumber = ({ kind, label, start, step = 1 }: Value): string =>
  kind === "number" && label.length <= lettersBesideOldNumber ? digits(step, Number(start)) : "";

function endsOf({ less, more }: Value): HTMLElement | undefined {
  return less || more
    ? make("p", { class: "row-ends" }, make("span", {}, less ?? ""), make("span", {}, more ?? ""))
    : undefined;
}

/** A panel makes its rows late, so it has to ask for their styles before the screen is ready. */
export const rowStyles = new URL("./value-editors.css", import.meta.url).href;

interface Given {
  readonly book: ValueBook;
  readonly spot: Spot;
  readonly hasEnds?: boolean;
}

/**
 * One value: its name, its control, and a key that puts it back once it was changed.
 * Make it before you wait for `screen.ready`, or it shows without its styles for a moment.
 * It doesn't follow the book by itself: call `show()` at the start and from `book.onChange`.
 */
export function valueRow(
  screen: Pick<PartsScreen, "wear">,
  { book, spot, hasEnds = false }: Given,
): Row {
  screen.wear(rowStyles);
  const value = book.valueOf(spot);
  const control = controlFor(book, spot);
  const old = make("span");
  const back = make(
    "button",
    {
      type: "button",
      class: "quiet-button row-back figures",
      onclick: ({ detail }: MouseEvent) => {
        const isFromKeyboard = detail === 0;
        book.reset(spot);
        if (isFromKeyboard) {
          node.querySelector<HTMLElement>(rowStop)?.focus({ preventScroll: true });
        }
      },
    },
    icon("undo"),
    old,
  );
  const node = make(
    "div",
    { class: `row row-${value.kind}` },
    make("span", { class: "row-name" }, value.label),
    back,
    ...control.nodes,
    hasEnds ? endsOf(value) : undefined,
    ...(control.under ?? []),
  );
  node.addEventListener("keydown", (event) => {
    const isWriting = event.target instanceof HTMLInputElement;
    if (["Delete", "Backspace"].includes(event.key) && !isWriting && book.isChanged(spot)) {
      event.preventDefault();
      book.reset(spot);
    }
  });
  function showStart(): void {
    const kept = book.valueOf(spot);
    const setting = readSetting(kept, kept.start);
    const words = word("value.putBack", { name: kept.label, setting });
    if (back.ariaLabel !== words) {
      back.title = words;
      back.setAttribute("aria-label", words);
      old.textContent = oldNumber(kept);
    }
  }
  showStart();
  return {
    node,
    spot,
    fold: () => control.fold?.() ?? false,
    show() {
      showStart();
      const isDifferent = book.isDifferent(spot);
      const letter = otherSlot[book.activeOf(spot.subject)];
      node.classList.toggle("changed", book.isChanged(spot));
      control.show(book.now(spot), isDifferent ? { letter, setting: book.other(spot) } : undefined);
    },
  };
}
