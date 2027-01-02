import type { Desk } from "../slice.ts";
import { writtenOn } from "../surface/typed-now.ts";

type Act = "undo" | "redo";

const modifier = /^(?:Control|Meta|Shift|Alt)$/;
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
  let deletionBeforeLastAct: object | undefined;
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
  let isAfterDeletion = false;
  function noteAct(): void {
    const deletion = drafts.lastDeletion();
    isAfterDeletion = deletion !== undefined && deletion !== deletionBeforeLastAct;
    deletionBeforeLastAct = deletion;
  }
  root.addEventListener("pointerdown", noteAct, true);
  root.addEventListener(
    "keydown",
    (event) => {
      if (!modifier.test((event as KeyboardEvent).key)) {
        noteAct();
      }
    },
    true,
  );
  root.addEventListener("keydown", (event) => {
    if (isAfterDeletion || !(event.target instanceof HTMLTextAreaElement)) {
      takes(event as KeyboardEvent);
    }
  });
  return {
    takes,
    takesAfterDeletion(event: KeyboardEvent): boolean {
      const deletion = drafts.lastDeletion();
      const isLastAct = deletion !== undefined && deletion !== deletionBeforeLastAct;
      return isLastAct && !writtenOn(event.composedPath()) && takes(event);
    },
  };
}
