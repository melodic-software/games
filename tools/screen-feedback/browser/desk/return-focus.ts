export type ReturnFocus = ReturnType<typeof openReturnFocus>;

export function openReturnFocus(root: ShadowRoot) {
  let opener: HTMLElement | undefined;
  let row = "";
  return {
    note(comment: string): void {
      const { activeElement } = root;
      const isByKey = activeElement?.matches(":focus-visible:not(textarea)");
      opener = isByKey && activeElement instanceof HTMLElement ? activeElement : undefined;
      row = `.thread[data-comment="${CSS.escape(comment)}"]`;
    },
    isLost: (): boolean =>
      root.activeElement
        ? !root.activeElement.checkVisibility()
        : document.activeElement === document.body,
    go(): boolean {
      const isThere = opener?.checkVisibility();
      const next = isThere ? opener : opener && root.querySelector<HTMLElement>(row);
      opener = undefined;
      next?.focus();
      return Boolean(next);
    },
  };
}
