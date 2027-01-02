import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

import { inRandomOrder } from "@melodic-software/random-order";

import type { DesignAnswer } from "../core/answer.ts";
import type { ComparedOption, Comparison } from "../core/generated/design-answer.ts";
import type { Plan, PlannedQuestion } from "../core/plan.ts";
import { type ShowFile, showAddress } from "./plan-round.ts";

/** The answer to a blind round. It always has the order that was drawn. */
export type DrawnAnswer = DesignAnswer &
  Required<Pick<DesignAnswer, "drawId" | "fingerprint" | "comparisons">>;

const firstLetter = "A".charCodeAt(0);

async function digestOf(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) {
    hash.update(part);
  }
  return hash.digest("hex");
}

function openDigests() {
  const known = new Map<string, { readonly mark: string; readonly digest: string }>();
  return async (file: string): Promise<string> => {
    const { dev, ino, size, mtimeNs, ctimeNs } = await stat(file, { bigint: true });
    const mark = [dev, ino, size, mtimeNs, ctimeNs].join();
    const before = known.get(file);
    if (before?.mark === mark) {
      return before.digest;
    }
    const digest = await digestOf(file);
    known.set(file, { mark, digest });
    return digest;
  };
}

/**
 * Changes with everything that a person compares: the questions, their options, and what the files
 * show. It fails if a file cannot be read.
 */
export function openFingerprint(plan: Plan, shows: readonly ShowFile[]): () => Promise<string> {
  const digestNow = openDigests();
  return async () =>
    fingerprintOf(
      plan,
      await Promise.all(shows.map(async ({ file, piece }) => [await digestNow(file), piece])),
    );
}

function fingerprintOf({ questions }: Plan, contents: readonly unknown[]): string {
  const contentAt = new Map(contents.map((content, index) => [showAddress(index), content]));
  const compared = questions.map(({ id, question, options }) => [
    id,
    question,
    options
      .map((option) => [
        option.id,
        option.shows.map(({ address, moment }) => [moment, contentAt.get(address)]),
      ])
      .toSorted(([one], [other]) => (String(one) < String(other) ? -1 : 1)),
  ]);
  return createHash("sha256").update(JSON.stringify(compared)).digest("hex");
}

const isDrawnFor = (fingerprint: string, answer: DesignAnswer): answer is DrawnAnswer =>
  answer.fingerprint === fingerprint;

const asked = (questions: readonly (PlannedQuestion | Comparison)[]): string =>
  JSON.stringify(
    questions.map(({ id, question, options }) => [
      id,
      question,
      options.map((option) => option.id).toSorted(),
    ]),
  );

/** After the end the choices are fixed, so what happens to the files does not matter any more. */
export const isSettled = (plan: Plan, answer: DesignAnswer): answer is DrawnAnswer =>
  answer.isFinished && asked(plan.questions) === asked(answer.comparisons ?? []);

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

function withNamesOf({ title, questions }: Plan, answer: DrawnAnswer): DrawnAnswer {
  const withName = (question: string, own: ComparedOption): ComparedOption => {
    const { options = [] } = questions.find(({ id }) => id === question) ?? {};
    return { ...own, name: options.find(({ id }) => id === own.id)?.name ?? own.name };
  };
  const comparisons = answer.comparisons.map((one) => ({
    ...one,
    options: one.options.map((own) => withName(one.id, own)),
  }));
  const named = { ...answer, title, comparisons };
  return JSON.stringify(named) === JSON.stringify(answer) ? answer : named;
}

/** The kept order with the names of today. If none fits the round, a new one is drawn. */
export function withDraw(
  plan: Plan,
  fingerprint: string,
  before: DesignAnswer | null,
): DrawnAnswer {
  if (before && isDrawnFor(fingerprint, before)) {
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
    fingerprint,
    comparisons: plan.questions.map(drawFor),
    words: "",
    ...(before?.notes !== undefined && { notes: before.notes }),
  };
}

/** A blind round is fixed once something was answered, or a letter could come to mean another option. */
export function obstacleIn(fingerprint: string, before: DesignAnswer): string | undefined {
  if (before.questions.length > 0) {
    return "It was answered before with the names in sight, so it cannot be blind any more.";
  }
  return isAnswered(before) && !isDrawnFor(fingerprint, before)
    ? "Something was answered, and its questions, options or files were changed after that."
    : undefined;
}
