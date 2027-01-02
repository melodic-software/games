import type { DesignAnswer, Option, Question, Spot } from "./generated/design-answer.ts";

export type { DesignAnswer, Spot };
export type AnsweredOption = Option;
export type Verdict = NonNullable<Option["verdict"]>;
export type Meaning = NonNullable<Spot["means"]>;
export const verdicts: readonly Verdict[] = ["yes", "almost", "no"];
export const meanings: readonly Meaning[] = ["keep", "change"];

/** One option of one question. */
export interface Place {
  readonly question: string;
  readonly option: string;
}
export const isSamePlace = (one: Place, other: Place): boolean =>
  one.question === other.question && one.option === other.option;

interface Asked {
  readonly id: string;
  readonly title: string;
  readonly questions: readonly {
    readonly id: string;
    readonly question: string;
    readonly options: readonly { readonly id: string; readonly name: string }[];
  }[];
}

const nothingSaid = { verdict: null, words: "", keep: "", wasPlayed: false } as const;

/**
 * A place for everything that is asked, with what was said before. What the round no longer asks
 * stays too: nobody loses a sentence because a file was changed.
 */
export function answerTo(round: Asked, by: string, before: DesignAnswer | null): DesignAnswer {
  const questions = round.questions.map(({ id, question, options }): Question => {
    const said = before?.questions.find((one) => one.id === id);
    const asked = options.map(({ id: own, name }): Option => {
      const old = said?.options.find((one) => one.id === own);
      return { ...nothingSaid, spots: [], ...old, id: own, name };
    });
    const others = said?.options.filter((one) => !options.some((own) => own.id === one.id)) ?? [];
    return { id, question, options: [...asked, ...others] };
  });
  const others =
    before?.questions.filter((one) => !round.questions.some(({ id }) => id === one.id)) ?? [];
  return {
    format: "design-answer",
    version: 1,
    round: round.id,
    title: round.title,
    by,
    changedAt: before?.changedAt ?? 0,
    isFinished: before?.isFinished ?? false,
    questions: [...questions, ...others],
    words: before?.words ?? "",
    ...(before?.comparisons && { comparisons: before.comparisons }),
    ...(before?.notes !== undefined && { notes: before.notes }),
  };
}

export const optionIn = (answer: DesignAnswer, place: Place): Option | undefined =>
  answer.questions
    .find(({ id }) => id === place.question)
    ?.options.find(({ id }) => id === place.option);

export const optionsOf = (answer: DesignAnswer): Option[] =>
  answer.questions.flatMap(({ options }) => options);

/** A spot that says nothing helps nobody in the next round. */
export const isSaid = ({ words, means }: Spot): boolean => words.trim() !== "" || means !== null;

export const saysAnything = ({ verdict, words, keep, spots }: Option): boolean =>
  verdict !== null || words !== "" || keep !== "" || spots.length > 0;

/** Whether anything was said at all. */
export const hasBegun = (answer: DesignAnswer): boolean =>
  answer.words !== "" || optionsOf(answer).some(saysAnything);

/** Gives `to` an empty place for each option that it lacks and `from` says something about. */
export function addPlaces(to: DesignAnswer, from: DesignAnswer): void {
  for (const { id, question, options } of from.questions) {
    for (const own of options.filter(saysAnything)) {
      if (!optionIn(to, { question: id, option: own.id })) {
        let into = to.questions.find((one) => one.id === id);
        if (!into) {
          into = { id, question, options: [] };
          to.questions.push(into);
        }
        into.options.push({ ...nothingSaid, spots: [], id: own.id, name: own.name });
      }
    }
  }
}
