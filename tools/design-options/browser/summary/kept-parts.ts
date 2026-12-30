import {
  type AnsweredOption,
  type DesignAnswer,
  optionIn,
  type Place,
  type Spot,
  saysAnything,
  type Verdict,
} from "../../core/answer.ts";
import {
  everyOption,
  faceOf,
  type PlacedOption,
  type Plan,
  type PlannedQuestion,
  type PlannedShow,
} from "../../core/plan.ts";

/** One thing that goes into the next round, whatever the verdict is. */
export interface Kept {
  readonly place: Place;
  /** Name of the option. */
  readonly from: string;
  readonly words: string;
  readonly show: PlannedShow | undefined;
  /** Where in the picture, when somebody pointed at it. */
  readonly spot?: Spot;
}

const rank: Readonly<Record<Verdict | "open" | "today", number>> = {
  yes: 0,
  almost: 1,
  no: 2,
  open: 3,
  today: 4,
};

/** The options of a question, the wanted ones first. How it is today comes last. */
export function rankedIn(question: PlannedQuestion, answer: DesignAnswer): readonly PlacedOption[] {
  const rankOf = ({ option, place }: PlacedOption): number =>
    rank[option.isToday ? "today" : (optionIn(answer, place)?.verdict ?? "open")];
  return everyOption({ questions: [question] }).toSorted(
    (one, other) => rankOf(one) - rankOf(other),
  );
}

export const keptIn = (plan: Plan, answer: DesignAnswer): readonly Kept[] =>
  everyOption(plan).flatMap(({ option, place }): Kept[] => {
    const { keep = "", spots = [] } = optionIn(answer, place) ?? {};
    const from = option.name;
    const inWords = { place, from, words: keep.trim(), show: faceOf(option) };
    const pointedAt = spots
      .filter(({ means }) => means === "keep")
      .map((spot) => ({
        place,
        from,
        words: spot.words.trim(),
        show: option.shows.find(({ file }) => file === spot.file),
        spot,
      }));
    return inWords.words ? [inWords, ...pointedAt] : pointedAt;
  });

/** What was said about options that the round no longer has. No other page shows it. */
export const goneIn = (
  plan: Plan,
  answer: DesignAnswer,
): readonly { readonly question: string; readonly own: AnsweredOption }[] =>
  answer.questions.flatMap(({ id, question, options }) => {
    const asked = plan.questions.find((one) => one.id === id)?.options ?? [];
    return options
      .filter((own) => saysAnything(own) && !asked.some((one) => one.id === own.id))
      .map((own) => ({ question, own }));
  });
