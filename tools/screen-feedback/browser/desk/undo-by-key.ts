import type { Desk } from "../slice.ts";

type Act = "undo" | "redo";

function actOf({ ctrlKey, metaKey, altKey, shiftKey, key }: KeyboardEvent): Act | undefined {
  if (!(ctrlKey || metaKey) || altKey) {
    return undefined;
  }
  const letter = key.toLowerCase();
  if (letter === "y" && !shiftKey) {
    return "redo";
  }
  return letter === "z" ? (shiftKey ? "redo" : "undo") : undefined;
}

export function undoByKey(root: ShadowRoot, drafts: Desk["drafts"]) {
  const isPossible = { undo: drafts.canUndo, redo: drafts.canRedo };
  function takes(event: KeyboardEvent): boolean {
    const act = actOf(event);
    if (!act || !isPossible[act]()) {
      return false;
    }
    event.preventDefault();
    void drafts[act]();
    return true;
  }
  root.addEventListener("keydown", (event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) {
      takes(event as KeyboardEvent);
    }
  });
  return takes;
}
