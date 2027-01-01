import type { Item } from "./annotation.ts";
import {
  type FilterName,
  filterAtStart,
  type SortingName,
  sortingAtStart,
} from "./comment-list.ts";
import type { FrameMark, FrameStyle, MovedMark, Places, Push, SessionState } from "./contracts.ts";
import { contentOf, type Edit, marksOf } from "./edit.ts";
import { type Happened, nothingRecent, withEvent } from "./recent.ts";

export function newTab() {
  const documents = new Set<(push: Push) => void>();
  let writing: Edit | undefined;
  let unsaved: readonly Edit[] = [];
  const lastKept = new Map<string, Edit<Item>>();
  let tool: string | undefined;
  let hiddenComments: readonly string[] = [];
  let filter = filterAtStart;
  let sorting = sortingAtStart;
  let places: Places = {};
  let recent = nothingRecent;
  let isOutdated = false;

  const isEditorOpen = (): boolean => writing !== undefined && documents.size > 0;

  function withOutcome(edit: Edit): Edit {
    const last = lastKept.get(edit.item.id);
    const isNotHeard = last && last.basedOn === edit.basedOn;
    return isNotHeard ? { ...edit, basedOn: contentOf(last.item) } : edit;
  }

  function tell(push: Push): void {
    for (const hear of documents) {
      hear(push);
    }
  }

  function setOutdated(next: boolean): void {
    if (next !== isOutdated) {
      isOutdated = next;
      tell({ type: "version", isOutdated });
    }
  }

  return {
    tell,
    isEditorOpen,
    loaded: (): void => setOutdated(false),
    changed: (): void => setOutdated(true),
    open(
      hear: (push: Push) => void,
      signal: AbortSignal,
      shared: Omit<
        SessionState,
        | "writing"
        | "unsaved"
        | "tool"
        | "hiddenComments"
        | "filter"
        | "sorting"
        | "isOutdated"
        | "recent"
      >,
    ): void {
      documents.add(hear);
      const own = {
        recent,
        isOutdated,
        unsaved,
        hiddenComments,
        filter,
        sorting,
        ...(writing && { writing }),
        ...(tool !== undefined && { tool }),
      };
      hear({ type: "session-state", sessionState: { ...shared, ...own } });
      whenEnded(signal, () => documents.delete(hear));
    },
    kept(edit: Edit<Item>): void {
      lastKept.set(edit.item.id, edit);
      writing &&= withOutcome(writing);
      unsaved = unsaved.map(withOutcome);
    },
    dropped: (id: string): void => void lastKept.delete(id),
    setUnsaved(next: readonly Edit[]): void {
      unsaved = next.map(withOutcome);
    },
    setWriting(next: Edit | undefined): void {
      const before = marksIn(writing);
      writing = next && withOutcome(next);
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
    hide(next: readonly string[]): void {
      hiddenComments = next;
      tell({ type: "hidden", hiddenComments });
    },
    filter(next: FilterName): void {
      filter = next;
      tell({ type: "filter", filter });
    },
    sort(next: SortingName): void {
      sorting = next;
      tell({ type: "sorting", sorting });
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
    openComment: (comment: string): void => tell({ type: "open-comment", comment }),
  };
}

const marksIn = (writing: Edit | undefined): string | undefined =>
  writing && JSON.stringify([writing.item.id, marksOf(writing.item)]);

export function whenEnded(signal: AbortSignal, act: () => void): void {
  if (signal.aborted) {
    act();
  } else {
    signal.addEventListener("abort", act, { once: true });
  }
}
