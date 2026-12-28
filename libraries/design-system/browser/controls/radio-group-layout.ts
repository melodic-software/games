/**
 * Puts the words of a lever under each other when one of them is wider than its place in the row.
 * Measuring asks the browser for a layout, so it is done only for new words, a new size of the
 * window, and a lever that was not seen before.
 */
export function stacking(lever: HTMLElement) {
  let isMeasured = false;
  const fit = ({ hasNewWords }: { readonly hasNewWords: boolean }): void => {
    isMeasured &&= !hasNewWords;
    if (isMeasured || lever.clientWidth === 0) {
      return;
    }
    isMeasured = true;
    lever.classList.remove("stacked");
    const isTight = [...lever.querySelectorAll("button")].some(
      ({ scrollWidth, clientWidth }) => scrollWidth > clientWidth,
    );
    lever.classList.toggle("stacked", isTight);
  };
  const over = new AbortController();
  addEventListener("resize", () => fit({ hasNewWords: true }), { signal: over.signal });
  return { fit, dispose: () => over.abort() };
}
