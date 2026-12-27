/** Lets a list fade out at the bottom while there is more of it, so no row looks cut off. */
export function softEnd(node: HTMLElement): void {
  const look = (): void => {
    const below = node.scrollHeight - node.clientHeight - node.scrollTop;
    node.toggleAttribute("data-more", below > 2);
  };
  node.addEventListener("scroll", look, { passive: true });
  const seen = new ResizeObserver(look);
  seen.observe(node);
  new MutationObserver(look).observe(node, {
    childList: true,
    subtree: true,
    attributeFilter: ["hidden", "class"],
  });
}
