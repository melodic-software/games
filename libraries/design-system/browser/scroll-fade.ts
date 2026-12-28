const pixelsThatCountAsTheEnd = 2;

/** Lets a list fade out at the bottom while there is more of it, so no row looks cut off. */
export function softEnd(node: HTMLElement): () => void {
  const look = (): void => {
    const below = node.scrollHeight - node.clientHeight - node.scrollTop;
    node.toggleAttribute("data-more", below > pixelsThatCountAsTheEnd);
  };
  const over = new AbortController();
  node.addEventListener("scroll", look, { passive: true, signal: over.signal });
  const seen = new ResizeObserver(look);
  seen.observe(node);
  const changed = new MutationObserver(look);
  changed.observe(node, {
    childList: true,
    subtree: true,
    attributeFilter: ["hidden", "class"],
  });
  return () => {
    over.abort();
    seen.disconnect();
    changed.disconnect();
  };
}
