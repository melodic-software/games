import { make } from "@melodic-software/design-system";

import type { Spot } from "../../core/generated/feedback-log.ts";
import { follow } from "./follow.ts";
import { resolve } from "./resolve.ts";

export interface Mark {
  readonly spot: Spot;
  readonly number?: number;
  readonly status: string;
}
const apart = 4;

const isInWindow = ({ left, top, right, bottom }: DOMRect): boolean =>
  right >= 0 && bottom >= 0 && left <= innerWidth && top <= innerHeight;

/** Shows all marks of this document, and keeps them at their places. */
export function markLayer(): {
  node: HTMLElement;
  show(marks: readonly Mark[]): void;
  stop(): void;
} {
  const node = make("div", { class: "marks", "aria-hidden": "true" });
  let drawn: {
    readonly mark: Mark;
    readonly outline: HTMLElement;
    readonly pin?: HTMLElement;
  }[] = [];
  let shown = "";
  const following = follow(place);

  function place(): void {
    const found = drawn.map(({ mark, outline, pin }) => {
      const now = resolve(mark.spot);
      outline.hidden = now === undefined;
      if (pin) {
        pin.hidden = now === undefined || !isInWindow(now.box);
      }
      if (now) {
        const { x, y, width, height } = now.box;
        outline.toggleAttribute("data-point", width === 0);
        Object.assign(outline.style, {
          left: `${x - apart}px`,
          top: `${y - apart}px`,
          width: `${width + 2 * apart}px`,
          height: `${height + 2 * apart}px`,
        });
        if (pin) {
          pin.style.left = `${Math.max(x, 2 * apart)}px`;
          pin.style.top = `${Math.max(y, 2 * apart)}px`;
        }
      }
      return now?.element;
    });
    following.also(found.filter((element) => element !== undefined));
  }

  return {
    node,
    show(marks) {
      const next = JSON.stringify(marks);
      if (next === shown) {
        return;
      }
      shown = next;
      drawn = marks.map((mark) => ({
        mark,
        outline: make("div", { class: `outline ${mark.status}` }),
        ...(mark.number !== undefined && {
          pin: make("b", { class: `pin number ${mark.status}` }, String(mark.number)),
        }),
      }));
      node.replaceChildren(
        ...drawn.flatMap(({ outline, pin }) => (pin ? [outline, pin] : [outline])),
      );
      place();
    },
    stop: following.stop,
  };
}
