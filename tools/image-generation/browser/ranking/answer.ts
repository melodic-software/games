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
  readonly refused: readonly string[];
}

export const leftOf = (pictures: readonly string[], presses: readonly Press[]): string[] =>
  pictures.filter((id) => presses.every(({ picture }) => picture !== id));

export function outcomeOf(pictures: readonly string[], { presses, ending }: Answer): Outcome {
  const left = leftOf(pictures, presses);
  if (ending === "skip") {
    return { state: "skipped", ranked: presses, refused: [] };
  }
  if (ending === "none-left") {
    return { state: "done", ranked: presses, refused: left };
  }
  if (presses.length > 0 && left.length <= 1) {
    const fallen = left.map((picture) => ({ picture, favorite: false }));
    return { state: "done", ranked: [...presses, ...fallen], refused: [] };
  }
  return { state: "begun", ranked: presses, refused: [] };
}

/** The other direction, so that a saved ranking can be undone key by key. */
export function answerFrom({ state, ranked, refused }: Outcome): Answer {
  if (state === "skipped") {
    return { presses: ranked, ending: "skip" };
  }
  if (refused.length > 0) {
    return { presses: ranked, ending: "none-left" };
  }
  const lastFellIntoPlace = state === "done" && ranked.length > 1;
  return { presses: lastFellIntoPlace ? ranked.slice(0, -1) : ranked, ending: null };
}
