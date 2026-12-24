import { make } from "../screen/element.ts";
import { stacking } from "./stacking.ts";

interface Option<Value extends string> {
  readonly value: Value;
  readonly words: string;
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
  const cap = make("span", { class: "lever-cap" });
  const notes = options.map(() => make("small", { hidden: true }));
  const stops = options.map(({ value, words }, index) =>
    make(
      "button",
      { type: "button", role: "radio", onclick: () => pick(value) },
      words,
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
  const fit = look === "roomy" ? stacking(node) : undefined;

  function show(value: Value): void {
    now = value;
    const place = options.findIndex((option) => option.value === value);
    node.style.setProperty("--stop", String(Math.max(0, place)));
    node.classList.toggle("unset", place < 0);
    stops.forEach((stop, index) => {
      stop.setAttribute("aria-checked", String(index === place));
      stop.tabIndex = index === Math.max(0, place) ? 0 : -1;
    });
    fit?.({ hasNewWords: false });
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
      const place = options.findIndex((option) => option.value === now);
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
    note(value, words) {
      const note = notes[options.findIndex((option) => option.value === value)];
      if (note && note.textContent !== words) {
        note.textContent = words;
        note.hidden = words === "";
        fit?.({ hasNewWords: true });
      }
    },
    mark(letter, value) {
      stops.forEach((stop, index) => {
        if (options[index]?.value === value && value !== undefined) {
          stop.dataset["other"] = letter;
        } else {
          delete stop.dataset["other"];
        }
      });
    },
  };
}
