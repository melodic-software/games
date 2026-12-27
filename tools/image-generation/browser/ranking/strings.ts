import { wordsFrom } from "@melodic-software/localization";

import type { Answer } from "./answer.ts";
import en from "./ranking.en.json" with { type: "json" };

export const word = wordsFrom({ en }, { folder: "browser/ranking" });

const firstPlaces = ["place.none", "place.1", "place.2", "place.3"] as const;

/** Place 0 has no place. A set has at most nine pictures. */
export const placeName = (place: number): string =>
  word(firstPlaces[place] ?? "place.later", { place });

/** claude-drawing is shown as Claude drawing. */
export const nameOf = (id: string): string =>
  id.charAt(0).toUpperCase() + id.slice(1).replaceAll("-", " ");

/** The one question that a set asks at this moment. */
export function questionFor(pictures: number, { presses }: Answer, isFavorite: boolean): string {
  if (pictures === 1) {
    return word(isFavorite ? "question.onlyFavorite" : "question.only");
  }
  if (isFavorite) {
    return word(presses.length === 0 ? "question.firstFavorite" : "question.nextFavorite");
  }
  return word(presses.length === 0 ? "question.first" : "question.next");
}

/** The number keys that a set listens to: 1-3. */
export const numberKeys = (pictures: number): string =>
  pictures === 1 ? "1" : `1\u2013${pictures}`;
