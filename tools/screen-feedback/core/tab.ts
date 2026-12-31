import type {
  FrameMark,
  FrameStyle,
  MovedMark,
  Places,
  Push,
  SessionState,
  Writing,
} from "./contracts.ts";
import { type Happened, nothingRecent, withEvent } from "./recent.ts";

export function newTab() {
  const documents = new Set<(push: Push) => void>();
  let writing: Writing | undefined;
  let tool: string | undefined;
  let places: Places = {};
  let recent = nothingRecent;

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
      shared: Omit<SessionState, "writing" | "tool" | "recent">,
    ): void {
      documents.add(hear);
      const own = {
        recent,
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
    tellHappened(happened: Happened): void {
      recent = withEvent(recent, happened);
      tell({ type: "happened", happened });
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

const marksIn = (writing: Writing | undefined): string | undefined =>
  writing &&
  JSON.stringify([
    writing.item.id,
    writing.item.target.map((one) => (typeof one === "string" ? one : one.id)),
  ]);

export function whenEnded(signal: AbortSignal, act: () => void): void {
  if (signal.aborted) {
    act();
  } else {
    signal.addEventListener("abort", act, { once: true });
  }
}
