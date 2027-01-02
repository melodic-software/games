import { make } from "../../dom/element.ts";
import { clamp, percentOf, type Scale, snapTo } from "../../scale.ts";
import { followDrag } from "./drag.ts";

interface Given {
  readonly name: string;
  readonly scale: Scale;
  readonly now: number;
  readonly start?: number;
  readonly read: (value: number) => string;
  readonly change: (value: number) => void;
  readonly settle?: () => void;
  readonly look?: "small";
}
export interface Slider {
  readonly node: HTMLElement;
  /** A start that is given is the one from here on. */
  show(value: number, start?: number): void;
  /** Goes to the nearest step and tells it, as if a hand had moved the thumb there. */
  move(value: number): void;
  /** A second mark on the same scale, for the other one in a comparison. */
  mark(letter: string, value: number | undefined): void;
  /** Paints the slot from one end to the other, so that it shows what each place gives. */
  tint(colors: readonly string[]): void;
}

const fineShare = 0.1;
const arrowShare = 0.01;
const pageShare = 0.1;

export function slider(given: Given): Slider {
  const { scale, read, change, settle, look } = given;
  const { min, max, step } = scale;
  const shareOf = (value: number): number => (clamp(value, min, max) - min) / (max - min);
  let { now, start } = given;
  const lit = make("span", { class: "slider-lit" });
  const thumb = make("span", { class: "slider-thumb" });
  const other = make("span", { class: "slider-mark", hidden: true });
  const notch = make("span", { class: "slider-start" });
  const run = make("div", { class: "slider-run" }, lit, notch, other, thumb);
  const node = make(
    "div",
    {
      class: look ? `slider ${look}` : "slider",
      role: "slider",
      tabindex: 0,
      "aria-label": given.name,
      "aria-valuemin": min,
      "aria-valuemax": max,
    },
    run,
  );

  function show(value: number, nextStart = start): void {
    now = value;
    start = nextStart;
    const share = shareOf(value);
    const from = shareOf(start ?? value);
    notch.hidden = start === undefined;
    notch.style.left = percentOf(from);
    run.style.setProperty("--at", String(share));
    lit.style.left = percentOf(Math.min(from, share));
    lit.style.width = percentOf(Math.abs(share - from));
    node.setAttribute("aria-valuenow", String(value));
    node.setAttribute("aria-valuetext", read(value));
  }
  function move(value: number): void {
    const next = snapTo(scale, value);
    if (next !== now) {
      show(next);
      change(next);
    }
  }

  let exact = now;
  let pixelsWide = 1;
  followDrag(node, {
    take({ target, clientX }) {
      const { left, width } = run.getBoundingClientRect();
      if (target !== thumb) {
        move(min + ((clientX - left) / width) * (max - min));
      }
      exact = now;
      pixelsWide = width;
    },
    move(pixelsRight, { shiftKey }) {
      exact += (pixelsRight / pixelsWide) * (max - min) * (shiftKey ? fineShare : 1);
      move(exact);
    },
    release: () => settle?.(),
  });

  node.addEventListener("keydown", (event) => {
    const small = event.shiftKey
      ? step
      : Math.max(step, snapTo({ min: 0, max, step }, (max - min) * arrowShare));
    const large = Math.max(step, (max - min) * pageShare);
    const next = {
      ArrowRight: now + small,
      ArrowUp: now + small,
      ArrowLeft: now - small,
      ArrowDown: now - small,
      PageUp: now + large,
      PageDown: now - large,
      Home: min,
      End: max,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      move(next);
    }
  });
  node.addEventListener("keyup", (event) => {
    if (
      event.key.startsWith("Arrow") ||
      ["PageUp", "PageDown", "Home", "End"].includes(event.key)
    ) {
      settle?.();
    }
  });

  show(now);
  return {
    node,
    show,
    move,
    mark(letter, value) {
      other.hidden = value === undefined;
      if (value !== undefined) {
        other.dataset["other"] = letter;
        other.style.left = percentOf(shareOf(value));
      }
    },
    tint(colors) {
      node.classList.add("tinted");
      run.style.setProperty("--tint", `linear-gradient(90deg, ${colors.join(", ")})`);
    },
  };
}
