/** Tells in the next frame, so that an answer may change the sizes it hears of. */
export function watchSizes(
  changed: (elements: readonly Element[]) => void,
): Pick<ResizeObserver, "observe" | "disconnect"> {
  const waiting = new Set<Element>();
  let frame = 0;
  const seen = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      waiting.add(target);
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const elements = [...waiting];
      waiting.clear();
      changed(elements);
    });
  });
  return {
    observe: (element) => seen.observe(element),
    disconnect() {
      seen.disconnect();
      cancelAnimationFrame(frame);
      waiting.clear();
    },
  };
}
