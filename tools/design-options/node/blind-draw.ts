import { randomUUID } from "node:crypto";

import { inRandomOrder } from "@melodic-software/random-order";

import type { DesignAnswer } from "../core/answer.ts";
import type { ComparedOption, Comparison } from "../core/generated/design-answer.ts";
import type { Plan, PlannedQuestion } from "../core/plan.ts";

/** The answer to a blind round. It always has the order that was drawn. */
export type DrawnAnswer = DesignAnswer & Required<Pick<DesignAnswer, "drawId" | "comparisons">>;

interface Asked {
  readonly id: string;
  readonly question: string;
  readonly options: readonly { readonly id: string }[];
}

const firstLetter = "A".charCodeAt(0);

const askedIn = (questions: readonly Asked[]): string =>
  JSON.stringify(
    questions.map(({ id, question, options }) => [
      id,
      question,
      options.map((option) => option.id).toSorted(),
    ]),
  );
const isDrawnFor = (plan: Plan, answer: DesignAnswer): answer is DrawnAnswer =>
  answer.drawId !== undefined && askedIn(answer.comparisons ?? []) === askedIn(plan.questions);

const isAnswered = ({ isFinished, words, comparisons = [] }: DesignAnswer): boolean =>
  isFinished ||
  words.trim() !== "" ||
  comparisons.some((one) => one.preference !== null || one.words.trim() !== "");

const drawFor = ({ id, question, options }: PlannedQuestion): Comparison => ({
  id,
  question,
  options: inRandomOrder(options).map((option, index) => ({
    letter: String.fromCharCode(firstLetter + index),
    id: option.id,
    name: option.name,
  })),
  preference: null,
  words: "",
});

function withNamesOf({ questions }: Plan, answer: DrawnAnswer): DrawnAnswer {
  const named = (question: string, own: ComparedOption): ComparedOption => {
    const { options = [] } = questions.find(({ id }) => id === question) ?? {};
    return { ...own, name: options.find(({ id }) => id === own.id)?.name ?? own.name };
  };
  const comparisons = answer.comparisons.map((one) => ({
    ...one,
    options: one.options.map((own) => named(one.id, own)),
  }));
  const isSame = JSON.stringify(comparisons) === JSON.stringify(answer.comparisons);
  return isSame ? answer : { ...answer, comparisons };
}

/** The kept order with the names of today. If none fits the round, a new one is drawn. */
export function withDraw(plan: Plan, before: DesignAnswer | null): DrawnAnswer {
  if (before && isDrawnFor(plan, before)) {
    return withNamesOf(plan, before);
  }
  return {
    format: "design-answer",
    version: 1,
    round: plan.id,
    title: plan.title,
    by: plan.by,
    changedAt: before?.changedAt ?? 0,
    isFinished: false,
    questions: [],
    drawId: randomUUID(),
    comparisons: plan.questions.map(drawFor),
    words: "",
    ...(before?.notes !== undefined && { notes: before.notes }),
  };
}

/** A blind round is fixed once something was answered, or a letter could come to mean another option. */
export function obstacleIn(plan: Plan, before: DesignAnswer): string | undefined {
  if (before.questions.length > 0) {
    return "It was answered before with the names in sight, so it cannot be blind any more.";
  }
  return isAnswered(before) && !isDrawnFor(plan, before)
    ? "Something was answered, and its questions or options were changed after that."
    : undefined;
}
