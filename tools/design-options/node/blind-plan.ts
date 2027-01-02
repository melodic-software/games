import type { Reveal } from "../core/blind-round.ts";
import type { Comparison } from "../core/generated/design-answer.ts";
import type { Plan, PlannedOption, PlannedQuestion, PlannedShow } from "../core/plan.ts";
import type { DrawnAnswer } from "./blind-draw.ts";
import { addressOf } from "./plan-round.ts";

type Comparisons = readonly Comparison[];
interface Lettered {
  readonly letter: string;
  readonly option: PlannedOption;
}

function inDrawnOrder(question: PlannedQuestion, comparisons: Comparisons): Lettered[] {
  const drawn = comparisons.find(({ id }) => id === question.id)?.options ?? [];
  return drawn.flatMap(({ id, letter }) =>
    question.options.filter((option) => option.id === id).map((option) => ({ letter, option })),
  );
}

/** What a person sees of a question, apart from its options. */
export const seenOf = (one: PlannedQuestion): Omit<PlannedQuestion, "options"> => {
  const { id, question, asks, moment, closeUp, moments } = one;
  return { id, question, asks, moment, ...(closeUp && { closeUp }), moments };
};

/** The plan with letters for all that says which option is which. */
export function hiddenPlan(plan: Plan, { edition, comparisons }: DrawnAnswer): Plan {
  function hideShow(show: PlannedShow, name: string): PlannedShow {
    const address = addressOf(edition, show.address);
    const { kind, widths, shape, piece, moment, hasSound } = show;
    return {
      name,
      kind,
      file: address,
      address,
      widths,
      shape,
      piece,
      ...(moment !== undefined && { moment }),
      isLive: false,
      hasSound,
    };
  }
  function hideOption({ letter, option: { shows } }: Lettered): PlannedOption {
    return {
      id: letter,
      name: letter,
      about: "",
      doubt: "",
      isToday: false,
      canBePlayed: false,
      variant: null,
      shows: shows.map((show, place) =>
        hideShow(show, shows.length > 1 ? `${letter} ${place + 1}` : letter),
      ),
    };
  }
  const hideQuestion = (question: PlannedQuestion): PlannedQuestion => ({
    ...seenOf(question),
    options: inDrawnOrder(question, comparisons).map(hideOption),
  });
  const { id, title, by, purpose, before, more, isPractice, questions } = plan;
  return {
    id,
    title,
    by,
    ...(purpose !== undefined && { purpose }),
    before,
    more,
    isPractice,
    questions: questions.map(hideQuestion),
  };
}

export const revealOf = ({ questions }: Plan, comparisons: Comparisons): Reveal =>
  Object.fromEntries(
    questions.map((question) => [
      question.id,
      inDrawnOrder(question, comparisons).map(({ letter, option }) => {
        const { name, about, aboutAt, doubt } = option;
        return { letter, name, about, ...(aboutAt && { aboutAt }), doubt };
      }),
    ]),
  );
