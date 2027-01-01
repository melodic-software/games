const isUsable = (one: HTMLElement): boolean => one.checkVisibility() && !one.matches(":disabled");

export function holdFocus(node: HTMLElement, key: HTMLElement) {
  let last: HTMLElement | undefined;
  const focused = (): Element | null => (node.getRootNode() as ShadowRoot).activeElement;
  node.tabIndex = -1;
  node.addEventListener("focusin", ({ target }) => {
    last = target instanceof HTMLElement ? target : undefined;
  });
  node.addEventListener("focusout", ({ target }) => {
    setTimeout(() => {
      if (last === target && focused() !== target) {
        last = undefined;
      }
    });
  });
  const changes = new MutationObserver(() => {
    const now = focused();
    if (last && !isUsable(last) && (now === null || now === last)) {
      (isUsable(key) ? key : node).focus({ preventScroll: true });
    }
  });
  return {
    begin: (): void =>
      changes.observe(node, {
        subtree: true,
        childList: true,
        attributeFilter: ["hidden", "disabled"],
      }),
    end(): void {
      changes.disconnect();
      last = undefined;
    },
  };
}
