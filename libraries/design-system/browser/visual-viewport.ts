const wholeAgainMilliseconds = 300;
const smallestZoom = 0.01;

const isWhole = (zoom: number): boolean => Math.abs(zoom - 1) < smallestZoom;

/**
 * Keeps something in its place and size while two fingers enlarge the page or its keyboard pushes
 * it aside. Answers with a way to let go of it.
 */
export function staysInView(node: HTMLElement): () => void {
  const seen = globalThis.visualViewport;
  if (!seen) {
    return () => undefined;
  }
  node.style.transformOrigin = "0 0";
  const place = (): void => {
    node.style.transform = isWhole(seen.scale)
      ? ""
      : `translate(${seen.offsetLeft}px, ${seen.offsetTop}px) scale(${1 / seen.scale})`;
  };
  seen.addEventListener("resize", place);
  seen.addEventListener("scroll", place);
  place();
  return () => {
    seen.removeEventListener("resize", place);
    seen.removeEventListener("scroll", place);
  };
}

/**
 * Lets a layer end above the keyboard of the screen, which covers a page without telling it. While
 * two fingers enlarge the page, nothing is covered. Answers with a way to let go of it.
 */
export function endsAboveKeyboard(layer: HTMLElement): () => void {
  const seen = globalThis.visualViewport;
  if (!seen) {
    return () => undefined;
  }
  const place = (): void => {
    const covered = isWhole(seen.scale) ? innerHeight - seen.height - seen.offsetTop : 0;
    layer.style.setProperty("--screen-inset", covered > 0 ? `0 0 ${covered}px` : null);
  };
  seen.addEventListener("resize", place);
  seen.addEventListener("scroll", place);
  place();
  return () => {
    seen.removeEventListener("resize", place);
    seen.removeEventListener("scroll", place);
  };
}

/** Shows the whole page again after somebody enlarged it, such as by touching a small field. */
export function seeWholeAgain(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta || isWhole(globalThis.visualViewport?.scale ?? 1)) {
    return;
  }
  const { content } = meta;
  meta.content = `${content}, maximum-scale=1`;
  setTimeout(() => {
    meta.content = content;
  }, wholeAgainMilliseconds);
}
