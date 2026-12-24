import { fader } from "@melodic-software/screen-parts";

import { digits, readSetting, signOf } from "../book/value.ts";
import type { Spot, ValueBook } from "../book/value-book.ts";
import { word } from "../words/own.ts";
import type { Control } from "./control.ts";
import { writtenField } from "./written-field.ts";

/** A fader for the hand and a window for the exact number. Typing on the fader fills the window. */
export function numberControl(book: ValueBook, spot: Spot): Control {
  const value = book.valueOf(spot);
  const { min = 0, max = 100, step = 1 } = value;
  const slide = fader({
    name: value.label,
    scale: { min, max, step },
    now: Number(book.now(spot)),
    start: Number(value.start),
    read: (next) => readSetting(value, next),
    change: (next) => book.set(spot, next),
    settle: () => book.settle(),
    look: "small",
  });
  slide.node.classList.add("row-run");
  const written = writtenField({
    name: word("value.inNumbers", { name: value.label }),
    unit: signOf(value),
    inputMode: "decimal",
    beside: slide.node,
    read: () => digits(step, Number(book.now(spot))),
    take(words) {
      const typed = Number(words.replace(",", "."));
      if (words === "" || !(typed >= min && typed <= max)) {
        return word("value.outOfRange", {
          least: digits(step, min),
          most: readSetting(value, max),
        });
      }
      slide.move(typed);
      book.settle();
      return undefined;
    },
  });
  slide.node.addEventListener("keydown", (event) => {
    if (/^[0-9.,-]$/.test(event.key) || event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      written.open(event.key === "Enter" ? undefined : event.key);
    }
  });

  return {
    nodes: [written.node, slide.node],
    under: [written.trouble],
    show(now, other) {
      slide.show(Number(now), Number(book.valueOf(spot).start));
      slide.mark(other?.letter ?? "", other && Number(other.setting));
      written.show();
    },
  };
}
