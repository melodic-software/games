import { make } from "../dom/element.ts";
import { type IconName, icon } from "./icon.ts";
import { stacking } from "./radio-group-layout.ts";

interface Option<Value extends string> {
  readonly value: Value;
  readonly words: string;
  readonly help?: string;
  readonly icon?: IconName;
}
interface Given<Value extends string> {
  readonly name: string;
  readonly options: readonly Option<Value>[];
  readonly now: Value;
  readonly choose: (value: Value) => void;
  readonly look?: "small" | "roomy";
}
export interface Lever<Value extends string> {
  readonly node: HTMLElement;
  show(value: Value): void;
  dispose(): void;
  /** A few small words under one of the choices. */
  note(value: Value, words: string): void;
  /** A small letter on the word that the other set has chosen. */
  mark(letter: string, value: Value | undefined): void;
}

const steps: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** One pale cap in a dark slot. It slides to whichever word is chosen. */
export function lever<Value extends string>(given: Given<Value>): Lever<Value> {
  const { name, options, choose, look } = given;
  let now = given.now;
  const placeOf = (value: Value): number => options.findIndex((option) => option.value === value);
  const cap = make("span", { class: "lever-cap" });
  const notes = options.map(() => make("small", { hidden: true }));
  const stops = options.map(({ value, words, help, icon: picture }, index) =>
    make(
      "button",
      { type: "button", role: "radio", title: help, onclick: () => pick(value) },
      picture && icon(picture),
      make("span", { class: "cap-words" }, words),
      notes[index],
    ),
  );
  const node = make(
    "div",
    { class: look ? `lever ${look}` : "lever", role: "radiogroup", "aria-label": name },
    cap,
    ...stops,
  );
  node.style.setProperty("--stops", String(options.length));
  const layout = look === "roomy" ? stacking(node) : undefined;

  function show(value: Value): void {
    now = value;
    const place = placeOf(value);
    node.style.setProperty("--stop", String(Math.max(0, place)));
    node.classList.toggle("unset", place < 0);
    stops.forEach((stop, index) => {
      stop.setAttribute("aria-checked", String(index === place));
      stop.tabIndex = index === Math.max(0, place) ? 0 : -1;
    });
    layout?.fit({ hasNewWords: false });
  }
  function pick(value: Value): void {
    if (value !== now) {
      show(value);
      choose(value);
    }
  }
  node.addEventListener("keydown", (event) => {
    const step = steps[event.key];
    if (step) {
      event.preventDefault();
      event.stopPropagation();
      const place = placeOf(now);
      const from = place < 0 && step < 0 ? 0 : place;
      const next = (from + step + options.length) % options.length;
      stops[next]?.focus();
      pick(options[next]?.value ?? now);
    }
  });
  show(now);
  return {
    node,
    show,
    dispose: () => layout?.dispose(),
    note(value, words) {
      const note = notes[placeOf(value)];
      if (note && note.textContent !== words) {
        note.textContent = words;
        note.hidden = words === "";
        layout?.fit({ hasNewWords: true });
      }
    },
    mark(letter, value) {
      stops.forEach((stop, index) => {
        if (options[index]?.value === value) {
          stop.dataset.other = letter;
        } else {
          delete stop.dataset.other;
        }
      });
    },
  };
}
