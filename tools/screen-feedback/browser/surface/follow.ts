import { autoUpdate } from "@floating-ui/dom";

const alsoMoving = ["transitionend", "animationend", "load", "timeupdate"];

/**
 * Calls when something on the page may have moved, at most once for each picture that is drawn. On a
 * page that stands still nothing runs.
 */
export function follow(moved: (hasNewWords: boolean) => void): {
  also(elements: readonly Element[]): void;
  /** Also when only the page around this frame has scrolled it away. */
  isOutside(element: Element): boolean;
  stop(): void;
} {
  const over = new AbortController();
  let frame: number | undefined;
  let hasNewWords = false;
  const tell = (): void => {
    const isNew = hasNewWords;
    hasNewWords = false;
    moved(isNew);
  };
  const soon = (): void => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      tell();
    });
  };
  const outside = new WeakSet<Element>();
  const sights = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      outside[isIntersecting ? "delete" : "add"](target);
    }
    // Why: the browser draws no pictures of a frame that nobody sees, so there will be no next one.
    tell();
  });
  const changes = new MutationObserver((records) => {
    hasNewWords ||= records.some(({ type }) => type !== "attributes");
    soon();
  });
  const everything = { subtree: true, childList: true, attributes: true, characterData: true };
  changes.observe(document, everything);
  for (const type of alsoMoving) {
    addEventListener(type, soon, { capture: true, passive: true, signal: over.signal });
  }
  const watched = new Map<Element, () => void>();
  return {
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
