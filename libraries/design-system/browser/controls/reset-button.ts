import { focusedIn } from "../dom/shadow-root.ts";
import { quietButton } from "./button.ts";

interface Given {
  readonly name: string;
  readonly words?: string;
  readonly back: () => void;
  readonly focusAfter?: () => HTMLElement | undefined;
}
export interface ResetButton {
  readonly node: HTMLButtonElement;
  show(isUsual: boolean): void;
}

/**
 * Puts something back as it usually is. It can be seen only while it is not.
 * Not inside a `label`: a click on its words would press it.
 */
export function resetButton({ name, words = "", back, focusAfter }: Given): ResetButton {
  const node = quietButton({ words, icon: "reset", name, class: "reset-button" }, () => {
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
