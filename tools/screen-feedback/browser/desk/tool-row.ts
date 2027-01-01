import { make } from "@melodic-software/design-system";

import { word } from "../strings.ts";

const steps: Partial<Record<string, (at: number, count: number) => number>> = {
  ArrowRight: (at, count) => (at + 1) % count,
  ArrowLeft: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

export function toolRow(nodes: readonly HTMLElement[]) {
  const node = make(
    "div",
    { class: "tools", role: "toolbar", "aria-label": word("panel.tools") },
    ...nodes,
  );
  let stop: HTMLButtonElement | undefined;
  const usable = (): HTMLButtonElement[] =>
    [...node.querySelectorAll("button")].filter((key) => !key.disabled && key.checkVisibility());
  function stopAt(next: HTMLButtonElement | undefined): void {
    stop = next;
    for (const key of node.querySelectorAll("button")) {
      key.tabIndex = key === next ? 0 : -1;
    }
  }
  node.addEventListener("focusin", ({ target }) =>
    stopAt(usable().find((key) => key === target) ?? stop),
  );
  node.addEventListener("keydown", (event) => {
    const keys = usable();
    const at = keys.findIndex((key) => key === event.target);
    const next = steps[event.key]?.(at, keys.length);
    if (at >= 0 && next !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      keys[next]?.focus();
    }
  });
  return {
    node,
    focus(): boolean {
      stop?.focus();
      return stop?.matches(":focus") ?? false;
    },
    show(): void {
      if (!stop || !usable().includes(stop)) {
        const hadFocus = stop?.matches(":focus") ?? false;
        stopAt(usable()[0]);
        if (hadFocus) {
          stop?.focus();
        }
      }
    },
  };
}
