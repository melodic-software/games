import { hostOf } from "../dom/shadow-root.ts";

let units = new WeakMap<Element, { readonly at: CSSNumberish | null; readonly unit: number }>();
const forget = (): void => {
  units = new WeakMap();
};

/**
 * One unit of the look in pixels. Everything grows with the window through it. It is measured once a
 * frame, and again when the size changes. The browser adds the same listener only once.
 */
export function unitOf(node: Node): number {
  const host = hostOf(node);
  const at = document.timeline.currentTime;
  const last = units.get(host);
  if (last && at !== null && last.at === at) {
    return last.unit;
  }
  addEventListener("resize", forget, { capture: true });
  const unit = Number.parseFloat(getComputedStyle(host).fontSize);
  units.set(host, { at, unit });
  return unit;
}

let less: MediaQueryList | undefined;

/** Whether this person wants less movement. Give it a part, or the host of the screen itself. */
export function isStill(node: Node): boolean {
  const host = hostOf(node);
  const isAsked = host instanceof HTMLElement && host.dataset["movement"] === "less";
  less ??= matchMedia("(prefers-reduced-motion: reduce)");
  return isAsked || less.matches;
}

/** A color, a time or a size as the look has it now. A canvas cannot read a style sheet. */
export const tokenOf = (node: Element, name: string): string =>
  getComputedStyle(node).getPropertyValue(`--${name}`).trim();
