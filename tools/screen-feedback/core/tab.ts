import type {
  FrameMark,
  FrameStyle,
  MovedMark,
  Places,
  Push,
  SessionState,
  Writing,
} from "./contracts.ts";

/** What belongs to one tab of the browser. It outlives the documents in the tab and is not stored. */
export function newTab() {
  const documents = new Set<(push: Push) => void>();
  let writing: Writing | undefined;
  let tool: string | undefined;
  let places: Places = {};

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
      shared: Omit<SessionState, "writing" | "tool">,
    ): void {
      documents.add(hear);
      const own = {
        ...(writing && { writing }),
        ...(tool !== undefined && { tool }),
      };
      hear({ type: "session-state", sessionState: { ...shared, ...own } });
      whenEnded(signal, () => documents.delete(hear));
    },
    setWriting(next: Writing | undefined): void {
      const before = marksIn(writing);
      writing = next;
      if (marksIn(writing) !== before) {
        tell({ type: "editor", ...(writing && { writing }) });
      }
    },
    useTool(next: string | undefined): void {
      tool = next;
      tell({ type: "tool", ...(tool !== undefined && { tool }) });
    },
    passMark: (made: FrameMark): void => tell({ type: "mark", made }),
    passMoved: (moved: MovedMark): void => tell({ type: "moved", moved }),
    passFrameMoved: (): void => tell({ type: "frame-moved" }),
    passStyle: (shown: FrameStyle): void => tell({ type: "style", shown }),
    passPlaces(told: Places): void {
      places = { ...places, ...told };
      tell({ type: "places", places: told });
    },
    places: (): Places => (documents.size > 0 ? places : {}),
    goTo: (target: string): void => tell({ type: "go-to", target }),
  };
}

// Why: a word that is typed changes nothing on the page, and every document would hear of it.
const marksIn = (writing: Writing | undefined): string | undefined =>
  writing &&
  JSON.stringify([
    writing.item.id,
    writing.item.target.map((one) => (typeof one === "string" ? one : one.id)),
  ]);

function whenEnded(signal: AbortSignal, act: () => void): void {
  if (signal.aborted) {
    act();
  } else {
    signal.addEventListener("abort", act, { once: true });
  }
}
