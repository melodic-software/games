import { randomInt } from "node:crypto";

import type { DesignAnswer } from "../core/answer.ts";
import { letterAt } from "../core/blind-round.ts";
import type { ComparedOption, Comparison } from "../core/generated/design-answer.ts";
import type { Plan, PlannedQuestion } from "../core/plan.ts";

function shuffled<One>(all: readonly One[]): One[] {
  const order = [...all];
  for (let last = order.length - 1; last > 0; last -= 1) {
    const other = randomInt(last + 1);
    [order[last], order[other]] = [order[other] as One, order[last] as One];
  }
  return order;
}

const drawn = ({ options }: PlannedQuestion): ComparedOption[] =>
  shuffled(options).map(({ id, name }, index) => ({ letter: letterAt(index), id, name }));

const idsIn = (options: readonly { readonly id: string }[]): string =>
  JSON.stringify(options.map(({ id }) => id).toSorted());

function comparisonFor(question: PlannedQuestion, before: Comparison | undefined): Comparison {
  const { id, question: asked, options } = question;
  if (!before || idsIn(before.options) !== idsIn(options)) {
    const words = before?.words ?? "";
    return { id, question: asked, options: drawn(question), preference: null, words };
  }
  const nameOf = (own: ComparedOption): string =>
    options.find((option) => option.id === own.id)?.name ?? own.name;
  const named = before.options.map((own) => ({ ...own, name: nameOf(own) }));
  return { ...before, question: asked, options: named };
}

export function withDraw(plan: Plan, before: DesignAnswer | null): DesignAnswer {
  const comparisons = plan.questions.map((question) =>
    comparisonFor(
      question,
      before?.comparisons?.find(({ id }) => id === question.id),
    ),
  );
  if (before && JSON.stringify(comparisons) === JSON.stringify(before.comparisons)) {
    return before;
  }
  return {
    format: "design-answer",
    version: 1,
    round: plan.id,
    title: plan.title,
    by: plan.by,
    changedAt: before?.changedAt ?? 0,
    isFinished: before?.isFinished ?? false,
    questions: [],
    comparisons,
    words: before?.words ?? "",
    ...(before?.notes !== undefined && { notes: before.notes }),
  };
}

export function obstacleIn(plan: Plan, before: DesignAnswer): string | undefined {
  if (before.questions.length > 0) {
    return "It was answered before with the names in sight, so it cannot be blind any more.";
  }
  const asked = ({ id, options }: Pick<PlannedQuestion, "id"> & Pick<Comparison, "options">) =>
    `${id} ${idsIn(options)}`;
  const now = plan.questions.map(({ id, options }) => `${id} ${idsIn(options)}`);
  const isSame = JSON.stringify(now) === JSON.stringify(before.comparisons?.map(asked));
  return before.isFinished && !isSame
    ? "It is finished, and its questions or options were changed after that."
    : undefined;
}
