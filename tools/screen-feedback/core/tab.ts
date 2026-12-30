import type { Some } from "./annotation.ts";
import type { FrameMark, Push, Snapshot, Writing } from "./contracts.ts";
import type { Action } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";

/** What belongs to one tab of the browser. It outlives the documents in the tab and is not stored. */
export function newTab() {
  const documents = new Set<(push: Push) => void>();
  let writing: Writing | undefined;
  let tool: string | undefined;
  let actions: readonly Action[] = [];

  const isEditorOpen = (): boolean => writing !== undefined && documents.size > 0;

  function tell(push: Push): void {
    for (const hear of documents) {
      hear(push);
    }
  }

  return {
    tell,
    isEditorOpen,
    open(
      hear: (push: Push) => void,
      signal: AbortSignal,
      shared: Omit<Snapshot, "isEditorOpen" | "writing" | "tool" | "actions">,
    ): void {
      documents.add(hear);
      const own = {
        isEditorOpen: isEditorOpen(),
        actions,
        ...(writing && { writing }),
        ...(tool !== undefined && { tool }),
      };
      hear({ type: "snapshot", snapshot: { ...shared, ...own } });
      whenEnded(signal, () => documents.delete(hear));
    },
    setWriting(next: Writing | undefined): void {
      const wasOpen = isEditorOpen();
      writing = next;
      if (isEditorOpen() !== wasOpen) {
        tell({ type: "editor", isOpen: isEditorOpen() });
      }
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
