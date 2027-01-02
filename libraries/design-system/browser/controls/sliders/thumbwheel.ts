import { make } from "../../dom/element.ts";
import { Drawing } from "../../repaint-scheduler.ts";
import { clamp } from "../../scale.ts";
import { followDrag } from "./drag.ts";
import { paintThumbwheel, type Shown } from "./thumbwheel-drawing.ts";

const scrolledPixelsPerRib = 50;
const mostScrolledAtOnce = 100;

interface Given {
  readonly name: string;
  readonly ribsAcross: number;
  readonly turn: (ribs: number) => void;
  readonly settle?: () => void;
  readonly keys: Readonly<Record<string, number>>;
  readonly look?: "small";
}
export interface Thumbwheel {
  readonly node: HTMLElement;
  show(shown: Shown): void;
  dispose(): void;
}

/** An edge-on thumbwheel under a needle. One rib is one step of whatever it turns. */
export function thumbwheel({ name, ribsAcross, turn, settle, keys, look }: Given): Thumbwheel {
  const canvas = make("canvas", { "aria-hidden": "true" });
  const node = make(
    "div",
    {
      class: look ? `thumbwheel ${look}` : "thumbwheel",
      role: "slider",
      tabindex: 0,
      "aria-label": name,
    },
    canvas,
    make("span", { class: "thumbwheel-needle" }),
  );
  let shown: Shown = { place: 0, first: 0, last: 0, words: "" };
  const drawing = new Drawing(() => paintThumbwheel({ node, canvas, ribsAcross, shown }));
  const over = new AbortController();
  const { signal } = over;
  const repaint = (): void => {
    if (!signal.aborted) {
      drawing.wish();
    }
  };

  const stopDrag = followDrag(node, {
    move: (pixelsRight) => turn((-pixelsRight / node.clientWidth) * ribsAcross),
    release: () => settle?.(),
  });
  node.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const scrolled = event.deltaY || event.deltaX;
      turn(clamp(scrolled, -mostScrolledAtOnce, mostScrolledAtOnce) / scrolledPixelsPerRib);
      settle?.();
    },
    { passive: false, signal },
  );
  node.addEventListener(
    "keydown",
    (event) => {
      const by = keys[event.key];
      if (by !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        turn(by);
        settle?.();
      }
    },
    { signal },
  );
  const seen = new ResizeObserver(repaint);
  seen.observe(node);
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
    dispose() {
      over.abort();
      stopDrag();
      seen.disconnect();
    },
  };
}
