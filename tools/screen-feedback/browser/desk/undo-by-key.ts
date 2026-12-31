import type { Desk } from "../slice.ts";

const isKeyToUndo = ({ ctrlKey, metaKey, altKey, shiftKey, key }: KeyboardEvent): boolean =>
  (ctrlKey || metaKey) && !altKey && !shiftKey && key.toLowerCase() === "z";

export function undoByKey(root: ShadowRoot, drafts: Desk["drafts"]) {
  function undoes(event: KeyboardEvent): boolean {
    const isUndo = isKeyToUndo(event) && drafts.canUndo();
    if (isUndo) {
      event.preventDefault();
      void drafts.undo();
    }
    return isUndo;
  }
  root.addEventListener("keydown", (event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) {
      undoes(event as KeyboardEvent);
    }
  });
  return undoes;
}
