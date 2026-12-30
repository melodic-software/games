/**
 * Calls when something on the page may have moved, at most once for each picture that is drawn. On a
 * page that stands still nothing runs.
 */
export function follow(moved: () => void): {
  also(elements: readonly Element[]): void;
  stop(): void;
} {
  const over = new AbortController();
  let frame: number | undefined;
  const soon = (): void => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      moved();
    });
  };
  const sizes = new ResizeObserver(soon);
  const changes = new MutationObserver(soon);
  changes.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
  });
  for (const type of ["scroll", "resize", "transitionend", "animationend", "load"]) {
    addEventListener(type, soon, {
      capture: true,
      passive: true,
      signal: over.signal,
    });
  }
  let watched: ReadonlySet<Element> = new Set();
  return {
    also(elements) {
      const next = new Set(elements);
      for (const gone of watched.difference(next)) {
        sizes.unobserve(gone);
      }
      for (const added of next.difference(watched)) {
        sizes.observe(added);
      }
      watched = next;
    },
    stop() {
      over.abort();
      sizes.disconnect();
      changes.disconnect();
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    },
  };
}
