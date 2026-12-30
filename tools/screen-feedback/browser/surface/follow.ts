const moving = [
  "scroll",
  "resize",
  "transitionrun",
  "transitionend",
  "animationstart",
  "animationend",
  "load",
  "timeupdate",
];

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
      if (isCarried()) {
        soon();
      }
    });
  };
  // Why: an animation that a script starts ends without an event, and the mark would stay on what stands there then.
  const isCarried = (): boolean =>
    watched.size > 0 &&
    document
      .getAnimations()
      .some(
        ({ effect, playState }) =>
          playState === "running" &&
          effect instanceof KeyframeEffect &&
          [...watched].some((element) => effect.target?.contains(element)),
      );
  const sizes = new ResizeObserver(soon);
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
  for (const type of moving) {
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
        sights.unobserve(gone);
        outside.delete(gone);
      }
      for (const added of next.difference(watched)) {
        if (added.shadowRoot) {
          changes.observe(added.shadowRoot, everything);
        }
        sizes.observe(added);
        sights.observe(added);
      }
      watched = next;
    },
    isOutside: (element) => outside.has(element),
    stop() {
      over.abort();
      sizes.disconnect();
      sights.disconnect();
      changes.disconnect();
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    },
  };
}
