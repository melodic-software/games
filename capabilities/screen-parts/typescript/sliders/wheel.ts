import { make } from "../screen/element.ts";
import { followDrag } from "./drag.ts";
import { clamp } from "./scale.ts";
import { paintWheel, type Shown } from "./wheel-drawing.ts";

interface Given {
  readonly name: string;
  readonly ribsAcross: number;
  readonly turn: (ribs: number) => void;
  readonly settle?: () => void;
  readonly keys: Readonly<Record<string, number>>;
  readonly look?: "small";
}
export interface Wheel {
  readonly node: HTMLElement;
  show(shown: Shown): void;
}

/** An edge-on ribbed wheel under a needle. One rib is one step of whatever it turns. */
export function wheel({ name, ribsAcross, turn, settle, keys, look }: Given): Wheel {
  const canvas = make("canvas", { "aria-hidden": "true" });
  const node = make(
    "div",
    {
      class: look ? `wheel ${look}` : "wheel",
      role: "slider",
      tabindex: 0,
      "aria-label": name,
    },
    canvas,
    make("span", { class: "wheel-needle" }),
  );
  let shown: Shown = { place: 0, first: 0, last: 0, words: "" };
  let isDue = false;

  const paint = (): void => {
    isDue = false;
    paintWheel({ node, canvas, ribsAcross, shown });
  };
  const repaint = (): void => {
    if (!isDue) {
      isDue = true;
      requestAnimationFrame(paint);
    }
  };

  followDrag(node, {
    move: (pixelsRight) => turn((-pixelsRight / node.clientWidth) * ribsAcross),
    release: () => settle?.(),
  });
  node.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      turn(clamp(event.deltaY || event.deltaX, -100, 100) / 50);
      settle?.();
    },
    { passive: false },
  );
  node.addEventListener("keydown", (event) => {
    const by = keys[event.key];
    if (by !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      turn(by);
      settle?.();
    }
  });
  new ResizeObserver(repaint).observe(node);
  document.fonts.ready.then(repaint);

  return {
    node,
    show(next) {
      shown = next;
      node.setAttribute("aria-valuemin", String(next.first));
      node.setAttribute("aria-valuemax", String(next.last));
      node.setAttribute("aria-valuenow", String(Number(next.place.toFixed(2))));
      node.setAttribute("aria-valuetext", next.words);
      repaint();
    },
  };
}
