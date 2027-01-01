import { make } from "@melodic-software/design-system";

import type { Draft } from "../slice.ts";
import { word } from "../strings.ts";
import type { ReturnFocus } from "./return-focus.ts";

const keysOfDictation: readonly string[] = [
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "Process",
  "Unidentified",
];
const isPaste = ({ ctrlKey, metaKey, shiftKey, code }: KeyboardEvent): boolean =>
  ((ctrlKey || metaKey) && code === "KeyV") || (shiftKey && code === "Insert");

export function openLateWords(
  arrived: (last: Draft, words: string) => void,
  { go: goBack }: Pick<ReturnFocus, "go">,
) {
  const node = make("textarea", {
    class: "unseen",
    tabIndex: -1,
    "aria-label": word("editor.late"),
  });
  let last: Draft | undefined;
  function take(): void {
    const words = node.value.trim();
    node.value = "";
    if (last && words !== "") {
      arrived(last, words);
    }
  }
  node.addEventListener("input", (event) => (event as InputEvent).isComposing || take());
  node.addEventListener("compositionend", take);
  return {
    node,
    waitFor(closed: Draft): void {
      last = closed;
      node.focus({ preventScroll: true });
    },
    letsGo(event: Event): boolean {
      const isKey =
        event instanceof KeyboardEvent &&
        event.type === "keydown" &&
        !event.repeat &&
        !event.isComposing &&
        !isPaste(event) &&
        !keysOfDictation.includes(event.key);
      const isOver = isKey && node.matches(":focus");
      if (!isOver || (event.key === "Escape" && goBack())) {
        return false;
      }
      node.blur();
      return true;
    },
  };
}
