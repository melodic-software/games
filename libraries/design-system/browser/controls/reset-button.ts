import { focusedIn } from "../dom/shadow-root.ts";
import { quietKey } from "./button.ts";

interface Given {
  readonly name: string;
  readonly words?: string;
  readonly back: () => void;
  readonly focusAfter?: () => HTMLElement | undefined;
}
export interface UsualKey {
  readonly node: HTMLButtonElement;
  show(isUsual: boolean): void;
}

/**
 * Puts something back as it usually is. It can be seen only while it is not.
 * Not inside a `label`: a click on its words would press it.
 */
export function usualKey({ name, words = "", back, focusAfter }: Given): UsualKey {
  const node = quietKey({ words, icon: "reset", name, class: "to-usual" }, () => {
    const hadKeyboard = focusedIn(node) === node;
    back();
    if (hadKeyboard) {
      focusAfter?.()?.focus({ preventScroll: true });
    }
  });
  return {
    node,
    show(isUsual) {
      node.disabled = isUsual;
    },
  };
}
