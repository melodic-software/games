import {
  type AnsweredOption,
  type DesignAnswer,
  isSaid,
  type Meaning,
  optionIn,
  optionsOf,
  type Place,
  type Spot,
} from "../../core/answer.ts";
import type { Edit } from "./session.ts";

/** Changes what was said about one option. */
export const inOption =
  (place: Place, change: (own: AnsweredOption) => void): Edit =>
  (answer) => {
    const own = optionIn(answer, place);
    if (own) {
      change(own);
    }
  };

const inSpots =
  (change: (spots: readonly Spot[]) => Spot[]): Edit =>
  (answer) => {
    for (const own of optionsOf(answer)) {
      own.spots = change(own.spots);
    }
  };

const inSpot = (id: number, change: (spot: Spot) => Spot): Edit =>
  inSpots((spots) => spots.map((spot) => (spot.id === id ? change(spot) : spot)));

export const writeAtSpot = (id: number, words: string): Edit =>
  inSpot(id, (spot) => ({ ...spot, words }));

/** Says it, or takes it back when it was said already. */
export const turnMeaning = (id: number, meaning: Meaning): Edit =>
  inSpot(id, (spot) => ({ ...spot, means: spot.means === meaning ? null : meaning }));

export const removeSpot = (id: number): Edit =>
  inSpots((spots) => spots.filter((spot) => spot.id !== id));

export const dropSilentSpot = (id: number): Edit =>
  inSpots((spots) => spots.filter((spot) => spot.id !== id || isSaid(spot)));

export const hasSilentSpot = (answer: DesignAnswer, id: number): boolean =>
  optionsOf(answer).some(({ spots }) => spots.some((spot) => spot.id === id && !isSaid(spot)));
