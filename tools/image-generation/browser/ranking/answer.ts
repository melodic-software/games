/** What a person pressed for one set of pictures, and what it means. Used by the page and by the program behind it. */

export interface Press {
  readonly picture: string;
  readonly favorite: boolean;
}
export interface Answer {
  /** Best first. */
  readonly presses: readonly Press[];
  readonly ending: "none-left" | "skip" | null;
}
export interface Outcome {
  readonly state: "done" | "skipped" | "begun";
  readonly ranked: readonly Press[];
  readonly rejected: readonly string[];
}

export const leftOf = (pictures: readonly string[], presses: readonly Press[]): string[] =>
  pictures.filter((id) => presses.every(({ picture }) => picture !== id));

export function outcomeOf(pictures: readonly string[], { presses, ending }: Answer): Outcome {
  const left = leftOf(pictures, presses);
  if (ending === "skip") {
    return { state: "skipped", ranked: presses, rejected: [] };
  }
  if (ending === "none-left") {
    return { state: "done", ranked: presses, rejected: left };
  }
  if (presses.length > 0 && left.length <= 1) {
    const fallen = left.map((picture) => ({ picture, favorite: false }));
    return { state: "done", ranked: [...presses, ...fallen], rejected: [] };
  }
  return { state: "begun", ranked: presses, rejected: [] };
}

/** The other direction, so that a saved ranking can be undone key by key. */
export function answerFrom({ state, ranked, rejected }: Outcome): Answer {
  if (state === "skipped") {
    return { presses: ranked, ending: "skip" };
  }
  if (rejected.length > 0) {
    return { presses: ranked, ending: "none-left" };
  }
  const lastFellIntoPlace = state === "done" && ranked.length > 1;
  return { presses: lastFellIntoPlace ? ranked.slice(0, -1) : ranked, ending: null };
}
