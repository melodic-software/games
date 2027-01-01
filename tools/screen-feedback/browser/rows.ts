interface Wanted {
  readonly key: string;
  readonly content: unknown;
  readonly draw: () => HTMLElement;
}
interface Shown {
  readonly content: string;
  readonly node: HTMLElement;
}

const keysOf = (node: HTMLElement | undefined): HTMLButtonElement[] => [
  ...(node?.querySelectorAll("button") ?? []),
];

export function openRows(list: HTMLElement) {
  let shown = new Map<string, Shown>();

  function focusNow(): (() => void) | undefined {
    const { activeElement } = list.getRootNode() as Document | ShadowRoot;
    for (const [key, { node }] of shown) {
      const at = keysOf(node).findIndex((one) => one === activeElement);
      if (at >= 0) {
        return () => {
          if (!activeElement?.matches(":focus")) {
            keysOf(shown.get(key)?.node)[at]?.focus({ preventScroll: true });
          }
        };
      }
    }
    return undefined;
  }
  return {
    show(wanted: readonly Wanted[]): void {
      const bringFocusBack = focusNow();
      const before = shown;
      shown = new Map(
        wanted.map(({ key, content, draw }) => {
          const next = JSON.stringify(content);
          const old = before.get(key);
          return [key, old?.content === next ? old : { content: next, node: draw() }];
        }),
      );
      const nodes = [...shown.values()].map(({ node }) => node);
      for (const old of [...list.children]) {
        if (!nodes.some((node) => node === old)) {
          old.remove();
        }
      }
      let at = list.firstElementChild;
      for (const node of nodes) {
        if (node === at) {
          at = at.nextElementSibling;
        } else {
          list.insertBefore(node, at);
        }
      }
      bringFocusBack?.();
    },
  };
}
