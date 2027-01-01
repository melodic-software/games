import { letterAt, type Reveal } from "../core/blind-round.ts";
import type { Comparison } from "../core/generated/design-answer.ts";
import type { Plan, PlannedOption, PlannedQuestion, PlannedShow } from "../core/plan.ts";
import { type ShowFile, showAddress } from "./plan-round.ts";

interface Given {
  readonly plan: Plan;
  readonly shows: readonly ShowFile[];
  readonly comparisons: readonly Comparison[];
}

const inDrawnOrder = (question: PlannedQuestion, { comparisons }: Given): PlannedOption[] => {
  const drawn = comparisons.find(({ id }) => id === question.id)?.options ?? [];
  return drawn.flatMap(({ id }) => question.options.filter((option) => option.id === id));
};

export function drawnFiles(given: Given): ShowFile[] {
  const fileAt = new Map(given.shows.map((file, index) => [showAddress(index), file]));
  return given.plan.questions
    .flatMap((question) => inDrawnOrder(question, given))
    .flatMap(({ shows }) => shows.flatMap(({ address }) => fileAt.get(address) ?? []));
}

export function hiddenPlan(given: Given, addressOf: (index: number) => string): Plan {
  let shown = 0;

  function hideShow(show: PlannedShow, name: string): PlannedShow {
    const address = addressOf(shown);
    shown += 1;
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
  function hideOption({ shows }: PlannedOption, index: number): PlannedOption {
    const letter = letterAt(index);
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
  const hideQuestion = (question: PlannedQuestion): PlannedQuestion => {
    const { id, question: words, asks, moment, closeUp, moments } = question;
    return {
      id,
      question: words,
      asks,
      moment,
      ...(closeUp && { closeUp }),
      moments,
      options: inDrawnOrder(question, given).map(hideOption),
    };
  };
  const { id, title, by, purpose, before, more, isPractice, questions } = given.plan;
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

export const revealOf = ({ plan, comparisons }: Omit<Given, "shows">): Reveal =>
  Object.fromEntries(
    plan.questions.map((question) => [
      question.id,
      inDrawnOrder(question, { plan, comparisons, shows: [] }).map(({ name, about }, index) => ({
        letter: letterAt(index),
        name,
        about,
      })),
    ]),
  );
