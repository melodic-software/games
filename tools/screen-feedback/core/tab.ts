import type { FrameMark, FrameStyle, Push, SessionState, Writing } from "./contracts.ts";

export function newTab() {
  const documents = new Set<(push: Push) => void>();
  let writing: Writing | undefined;
  let tool: string | undefined;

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
      shared: Omit<SessionState, "isEditorOpen" | "writing" | "tool">,
    ): void {
      documents.add(hear);
      const own = {
        isEditorOpen: isEditorOpen(),
        ...(writing && { writing }),
        ...(tool !== undefined && { tool }),
      };
      hear({ type: "session-state", sessionState: { ...shared, ...own } });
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
    passStyle: (shown: FrameStyle): void => tell({ type: "style", shown }),
  };
}

export function whenEnded(signal: AbortSignal, act: () => void): void {
  if (signal.aborted) {
    act();
  } else {
    signal.addEventListener("abort", act, { once: true });
  }
}
