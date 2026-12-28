import { make, say } from "../../dom/element.ts";
import type { Scale } from "../../scale.ts";
import { type UsualKey, usualKey } from "../reset-button.ts";
import { fader } from "./slider.ts";

interface Given {
  readonly name: string;
  readonly scale: Scale;
  readonly now: number;
  readonly usual: number;
  readonly read: (value: number) => string;
  readonly backName: string;
  readonly change?: (value: number) => void;
  readonly settle?: (value: number) => void;
}
export interface Slider {
  readonly node: HTMLElement;
  /** The part to drag, for a label, the focus or a tint. */
  readonly run: HTMLElement;
  readonly back: HTMLButtonElement;
  show(value: number): void;
}

/**
 * A fader with its value beside it, and a key that goes back to the usual one.
 * Not inside a `label`: a click on its words would press the key.
 */
export function slider(given: Given): Slider {
  const { name, scale, usual, read, backName, change, settle } = given;
  let { now } = given;
  const value = make("strong", { class: "slider-value figures" });
  const run = fader({
    name,
    scale,
    now,
    start: usual,
    read,
    change(next) {
      draw(next);
      change?.(next);
    },
    settle: () => settle?.(now),
  });
  const back: UsualKey = usualKey({
    name: backName,
    back() {
      show(usual);
      change?.(usual);
      settle?.(usual);
    },
    focusAfter: () => run.node,
  });
  function draw(next: number): void {
    now = next;
    say(value, read(next));
    back.show(next === usual);
  }
  function show(next: number): void {
    run.show(next);
    draw(next);
  }
  show(now);
  return {
    node: make("div", { class: "slider" }, run.node, value, back.node),
    run: run.node,
    back: back.node,
    show,
  };
}
