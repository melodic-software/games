import { icon, make, reasonOf } from "@melodic-software/design-system";
import { colorOf, fitting } from "@melodic-software/tuning-values/value.ts";
import type { Spot, ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import { word } from "../strings.ts";
import type { ColorMixer } from "./color-picker.ts";
import type { Control } from "./control.ts";
import { writtenField } from "./text-field.ts";

/** A swatch that opens a mixer, and a window for the written color. */
export function colorControl(book: ValueBook, spot: Spot): Control {
  const { label } = book.valueOf(spot);
  const seen = (one: Spot): string => colorOf(book.valueOf(one), book.now(one));
  const otherSwatch = make("i", { class: "swatch-other sample", hidden: true });
  const swatch = make(
    "button",
    { type: "button", class: "swatch", "aria-expanded": "false", onclick: () => turnMixer() },
    make("span", { class: "swatch-paint sample" }),
    otherSwatch,
    icon("down"),
  );
  const written = writtenField({
    name: word("color.written", { name: label }),
    beside: swatch,
    read: () => seen(spot),
    take(words) {
      const color = fitting(book.valueOf(spot), words);
      if (color === undefined) {
        return word("color.unknown", { example: seen(spot) });
      }
      book.set(spot, color);
      book.settle();
      return undefined;
    },
  });
  const under = make("div", { class: "mixer-slot", hidden: true });
  let mixer: ColorMixer | undefined;
  let loading: Promise<void> | undefined;
  let isOpen = false;

  async function loadMixer(): Promise<void> {
    const { colorMixer } = await import("./color-picker.ts");
    mixer = colorMixer({
      name: label,
      known: () =>
        book
          .idsOf(spot.subject, (one) => book.valueOf(one).kind === "color")
          .map((id) => seen({ subject: spot.subject, id })),
      change: (color) => book.set(spot, color),
      settle: () => book.settle(),
    });
    under.append(mixer.node);
  }
  function showMixer(isWanted: boolean): void {
    isOpen = isWanted;
    swatch.setAttribute("aria-expanded", String(isOpen));
    under.hidden = !isOpen || !mixer;
    if (isOpen && mixer) {
      mixer.show(seen(spot));
      under.scrollIntoView({ block: "nearest" });
    }
  }
  async function turnMixer(): Promise<void> {
    showMixer(!isOpen);
    if (!mixer) {
      try {
        loading ??= loadMixer();
        await loading;
        showMixer(isOpen);
      } catch (error) {
        loading = undefined;
        showMixer(false);
        written.complain(reasonOf(error));
      }
    }
  }
  swatch.addEventListener("keydown", (event) => {
    if (event.key === "#") {
      event.preventDefault();
      written.open();
    }
  });

  return {
    nodes: [swatch, written.node],
    under: [written.trouble, under],
    fold() {
      const wasOpen = isOpen;
      if (wasOpen) {
        void turnMixer();
        swatch.focus();
      }
      return wasOpen;
    },
    show(now, other) {
      const color = colorOf(book.valueOf(spot), now);
      swatch.style.setProperty("--now", color);
      swatch.setAttribute("aria-label", word("color.mix", { name: label, color }));
      otherSwatch.hidden = !other;
      if (other) {
        otherSwatch.style.background = colorOf(book.valueOf(spot), other.setting);
        otherSwatch.dataset["other"] = other.letter;
      }
      written.show();
      if (isOpen) {
        mixer?.show(color);
      }
    },
  };
}
