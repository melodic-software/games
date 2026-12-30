import type { Some } from "./annotation.ts";
import type { FrameMark, Push, Snapshot } from "./contracts.ts";
import type { Action } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";

/** What belongs to one tab of the browser. It outlives the documents in the tab and is not stored. */
export function newTab() {
  const documents = new Set<(push: Push) => void>();
  let editor: AbortSignal | undefined;
  let tool: string | undefined;
  let actions: readonly Action[] = [];

  const isEditorOpen = (): boolean => editor !== undefined;

  function tell(push: Push): void {
    for (const hear of documents) {
      hear(push);
    }
  }

  function setEditor(now: AbortSignal | undefined): void {
    editor = now;
    tell({ type: "editor", isOpen: isEditorOpen() });
  }

  return {
    tell,
    isEditorOpen,
    open(
      hear: (push: Push) => void,
      signal: AbortSignal,
      shared: Omit<Snapshot, "isEditorOpen" | "tool" | "actions">,
    ): void {
      const own = {
        isEditorOpen: isEditorOpen(),
        actions,
        ...(tool !== undefined && { tool }),
      };
      hear({ type: "snapshot", snapshot: { ...shared, ...own } });
      documents.add(hear);
      whenEnded(signal, () => documents.delete(hear));
    },
    openEditor(signal: AbortSignal): void {
      setEditor(signal);
      whenEnded(signal, () => {
        if (editor === signal) {
          setEditor(undefined);
        }
      });
    },
    useTool(next: string | undefined): void {
      tool = next;
      tell({ type: "tool", ...(tool !== undefined && { tool }) });
    },
    passMark: (made: FrameMark): void => tell({ type: "mark", made }),
    note(added: Some<Action>): void {
      actions = [...actions, ...added].slice(-limits.actions);
      tell({ type: "actions", actions });
    },
  };
}

function whenEnded(signal: AbortSignal, act: () => void): void {
  if (signal.aborted) {
    act();
  } else {
    signal.addEventListener("abort", act, { once: true });
  }
}
