/**
 * Puts the words of a radio group under each other when one of them is wider than its place in the row.
 * Measuring asks the browser for a layout, so it is done only for new words, a new size of the
 * window, and a radio group that was not seen before.
 */
export function stacking(radioGroup: HTMLElement) {
  let isMeasured = false;
  const fit = ({ hasNewWords }: { readonly hasNewWords: boolean }): void => {
    isMeasured &&= !hasNewWords;
    if (isMeasured || radioGroup.clientWidth === 0) {
      return;
    }
    isMeasured = true;
    radioGroup.classList.remove("stacked");
    const isTight = [...radioGroup.querySelectorAll("button")].some(
      ({ scrollWidth, clientWidth }) => scrollWidth > clientWidth,
    );
    radioGroup.classList.toggle("stacked", isTight);
  };
  const over = new AbortController();
  addEventListener("resize", () => fit({ hasNewWords: true }), { signal: over.signal });
  return { fit, dispose: () => over.abort() };
}
