import { make } from "../dom/element.ts";
import { clamp } from "../scale.ts";
import { word } from "../strings.ts";
import { quietKey } from "./button.ts";

interface Size {
  readonly width: number;
  readonly height: number;
}
export interface ZoomPlace {
  readonly node: HTMLElement;
  /** Smaller and larger, for the page to put where it has room. */
  readonly keys: readonly HTMLElement[];
  /** The size is that of the content itself, before it is made to fit. */
  show(content: HTMLElement, size: Size): void;
  dispose(): void;
}

const timesWhole = [1, 1.5, 2.25, 3.5, 5];

/** Shows something whole, and larger on request. Its middle stays where it was. */
export function openZoomPlace(): ZoomPlace {
  const sheet = make("div", { class: "zoom-sheet" });
  const node = make("div", { class: "zoom-place" }, sheet);
  const smaller = quietKey({ words: "−", name: word("zoom.smaller") }, () => turn(-1));
  const larger = quietKey({ words: "+", name: word("zoom.larger") }, () => turn(1));
  let shown: { readonly content: HTMLElement; readonly size: Size } | undefined;
  let step = 0;

  function draw(): void {
    if (!shown || node.clientWidth === 0) {
      return;
    }
    const { content, size } = shown;
    const across = (node.scrollLeft + node.clientWidth / 2) / Math.max(1, sheet.offsetWidth);
    const down = (node.scrollTop + node.clientHeight / 2) / Math.max(1, sheet.offsetHeight);
    const whole = Math.min(node.clientWidth / size.width, node.clientHeight / size.height);
    const scale = whole * (timesWhole[step] ?? 1);
    sheet.style.width = `${size.width * scale}px`;
    sheet.style.height = `${size.height * scale}px`;
    content.style.width = `${size.width}px`;
    content.style.height = `${size.height}px`;
    content.style.transform = `scale(${scale})`;
    node.scrollLeft = across * sheet.offsetWidth - node.clientWidth / 2;
    node.scrollTop = down * sheet.offsetHeight - node.clientHeight / 2;
    smaller.disabled = step === 0;
    larger.disabled = step === timesWhole.length - 1;
  }
  function turn(by: number): void {
    step = clamp(step + by, 0, timesWhole.length - 1);
    draw();
  }
  let frame = 0;
  const seen = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  });
  seen.observe(node);
  return {
    node,
    keys: [smaller, larger],
    show(content, size) {
      shown = { content, size };
      step = 0;
      sheet.replaceChildren(content);
      draw();
    },
    dispose() {
      seen.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
