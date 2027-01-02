import { make, say, slider } from "@melodic-software/design-system";

interface Given {
  readonly name: string;
  readonly scale: { readonly min: number; readonly max: number; readonly step: number };
  readonly start: number;
  readonly help: string;
  readonly read: (value: number) => string;
  readonly change: (value: number) => void;
}
export interface Slide {
  readonly node: HTMLElement;
  show(value: number | undefined): void;
}

export function slideOf({ name, scale, start, help, read, change }: Given): Slide {
  const value = make("output", { class: "figures" });
  const run = slider({ name, scale, now: start, start, read, change, look: "small" });
  return {
    node: make("div", { class: "slide", title: help }, run.node, value),
    show(next) {
      run.show(next ?? start);
      say(value, next === undefined ? "" : read(next));
    },
  };
}
