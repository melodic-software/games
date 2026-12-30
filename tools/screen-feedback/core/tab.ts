import type { FrameMark, FrameStyle, Places, Push, Snapshot, Writing } from "./contracts.ts";
import type { OpenSettings } from "./open-settings.ts";
import type { Given } from "./settings.ts";

/** What belongs to one tab of the browser. It outlives the documents in the tab and is not stored. */
export function newTab(settings: Pick<OpenSettings, "with">) {
  const documents = new Set<(push: Push) => void>();
  let writing: Writing | undefined;
  let tool: string | undefined;
  let page: Given = {};
  let set = settings.with(page);

  const isEditorOpen = (): boolean => writing !== undefined && documents.size > 0;

  function tell(push: Push): void {
    for (const hear of documents) {
      hear(push);
    }
  }

  function tellSettings(): void {
    const next = settings.with(page);
    // Why: a file that this program writes itself is heard of a second time.
    if (JSON.stringify(next) !== JSON.stringify(set)) {
      set = next;
      tell({ type: "settings", settings: set });
    }
  }

  return {
    tell,
    tellSettings,
    isEditorOpen,
    open(
      hear: (push: Push) => void,
      signal: AbortSignal,
      shared: Omit<Snapshot, "writing" | "tool" | "settings">,
    ): void {
      documents.add(hear);
      const own = {
        settings: set,
        ...(writing && { writing }),
        ...(tool !== undefined && { tool }),
      };
      hear({ type: "snapshot", snapshot: { ...shared, ...own } });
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
    passStyle: (shown: FrameStyle): void => tell({ type: "style", shown }),
    passPlaces: (places: Places): void => tell({ type: "places", places }),
    goTo: (spot: string): void => tell({ type: "go-to", spot }),
    passSettings(asked: Given): void {
      page = asked;
      tellSettings();
    },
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
