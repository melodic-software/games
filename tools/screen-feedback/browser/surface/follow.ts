import { autoUpdate } from "@floating-ui/dom";

const alsoMoving = ["scroll", "transitionend", "animationend", "load", "timeupdate"];

export function follow(moved: () => void): {
  takeNews(): boolean;
  also(elements: readonly Element[]): void;
  isOutside(element: Element): boolean;
  stop(): void;
} {
  const over = new AbortController();
  let frame: number | undefined;
  let isNew = false;
  const soon = (): void => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      moved();
    });
  };
  const outside = new WeakSet<Element>();
  const sights = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      outside[isIntersecting ? "delete" : "add"](target);
    }
    moved();
  });
  const changes = new MutationObserver((records) => {
    isNew ||= records.some(({ attributeName }) => attributeName !== "style");
    soon();
  });
  const everything = { subtree: true, childList: true, attributes: true, characterData: true };
  changes.observe(document, everything);
  for (const type of alsoMoving) {
    addEventListener(type, soon, { capture: true, passive: true, signal: over.signal });
  }
  const watched = new Map<Element, () => void>();
  return {
    takeNews() {
      const wasNew = isNew;
      isNew = false;
      return wasNew;
    },
    also(elements) {
      const next = new Set(elements);
      for (const [gone, release] of watched) {
        if (!next.has(gone)) {
          release();
          watched.delete(gone);
          sights.unobserve(gone);
          outside.delete(gone);
        }
      }
      for (const added of next.difference(watched)) {
        if (added.shadowRoot) {
          changes.observe(added.shadowRoot, everything);
        }
        sights.observe(added);
        watched.set(added, autoUpdate(added, null, soon));
      }
    },
    isOutside: (element) => outside.has(element),
    stop() {
      over.abort();
      for (const release of watched.values()) {
        release();
      }
      sights.disconnect();
      changes.disconnect();
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    },
  };
}
