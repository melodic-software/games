import type { DesignAnswer } from "../../core/answer.ts";
import { type Draft, unsavedIn } from "./merge-draft.ts";

export type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
export interface KeptDraft extends Draft {
  /** Where the browser keeps it. */
  readonly place: string;
}

/** Forgets everything with the page. Practice must not leave words behind for the real round. */
export function passingShelf(): Shelf {
  const kept = new Map<string, string>();
  return {
    get length() {
      return kept.size;
    },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (place) => kept.get(place) ?? null,
    setItem: (place, content) => {
      kept.set(place, content);
    },
    removeItem: (place) => {
      kept.delete(place);
    },
  };
}

/**
 * What could not be saved yet, kept in the browser. Each opening has its own place, so that no window
 * writes over another. A draft about other options knows no state of this round, so it never goes on
 * by itself: a choice could be meant for what is no longer shown.
 */
export function openDrafts(shelf: Shelf, round: string, edition: string) {
  const start = `look-round ${round} not saved `;
  function read(place: string): KeptDraft[] {
    try {
      const { edition: shown, knows, answer } = JSON.parse(shelf.getItem(place) ?? "");
      return [{ place, knows: shown === edition ? knows : [], answer }];
    } catch {
      return [];
    }
  }
  const newest = (draft: KeptDraft): KeptDraft => read(draft.place)[0] ?? draft;
  return {
    placeOf: (visit: number): string => `${start}${visit}`,
    keep(place: string, { knows, answer }: Draft): boolean {
      try {
        shelf.setItem(place, JSON.stringify({ edition, knows, answer }));
        return true;
      } catch {
        return false;
      }
    },
    drop(place: string): void {
      shelf.removeItem(place);
    },
    newest,
    dropUnchanged(draft: KeptDraft): void {
      if (newest(draft).answer.changedAt === draft.answer.changedAt) {
        shelf.removeItem(draft.place);
      }
    },
    all(): KeptDraft[] {
      const places = Array.from({ length: shelf.length }, (_, index) => shelf.key(index) ?? "");
      return places
        .filter((place) => place.startsWith(start))
        .flatMap(read)
        .toSorted((one, other) => other.answer.changedAt - one.answer.changedAt);
    },
  };
}

export interface Sorted {
  /** Nobody else saved anything since this one was written, so it simply goes on. */
  readonly goesOn: KeptDraft | undefined;
  /** These say something that the answer does not say. Only the person may take or drop them. */
  readonly toAsk: readonly KeptDraft[];
  /** Everything in these is saved. */
  readonly done: readonly KeptDraft[];
}

/** What to do with the drafts, now that the file says this. A saved word is never replaced here. */
export function sortDrafts(drafts: readonly KeptDraft[], saved: DesignAnswer): Sorted {
  const goesOn = drafts.find(({ knows }) => knows.includes(saved.changedAt));
  const now = goesOn?.answer ?? saved;
  const others = drafts.filter((draft) => draft !== goesOn);
  const isToAsk = ({ answer }: KeptDraft): boolean => unsavedIn(answer, now).length > 0;
  return { goesOn, toAsk: others.filter(isToAsk), done: others.filter((draft) => !isToAsk(draft)) };
}
