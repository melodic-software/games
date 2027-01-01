import { constants } from "node:http2";

import { Refusal } from "@melodic-software/local-web-server";

import type { DesignAnswer } from "../core/answer.ts";
import { answeredIn, type BlindAnswer, type LetterPreference } from "../core/blind-round.ts";
import type { Comparison } from "../core/generated/design-answer.ts";
import type { DrawnAnswer } from "./blind-draw.ts";
import words from "./design-options.en.json" with { type: "json" };

type Preference = Comparison["preference"];

const { HTTP_STATUS_FORBIDDEN: forbidden } = constants;

function inLetters({ preference, options }: Comparison): LetterPreference | null {
  if (preference?.says !== "prefers") {
    return preference;
  }
  const own = options.find(({ id }) => id === preference.option);
  return own ? { says: "prefers", letter: own.letter } : null;
}

function inIds(said: unknown, { options }: Comparison): Preference {
  if (said === null) {
    return null;
  }
  const { says, letter } = Object(said);
  if (says === "no-difference") {
    return { says };
  }
  const own = options.find((option) => option.letter === letter);
  if (says !== "prefers" || !own) {
    throw new Refusal(words.noAnswer);
  }
  return { says, option: own.id };
}

export const forPage = (answer: DrawnAnswer): BlindAnswer => ({
  changedAt: answer.changedAt,
  isFinished: answer.isFinished,
  words: answer.words,
  replies: answer.comparisons.map((one) => ({
    id: one.id,
    preference: inLetters(one),
    words: one.words,
  })),
});

/** Whether a page of a blind round could have sent this, also one with an order that is not known. */
export const isFromPage = (drawId: unknown, sent: unknown): boolean =>
  typeof drawId === "string" && Array.isArray(Object(sent).replies);

export function fromPage(sent: unknown, kept: DrawnAnswer): DrawnAnswer {
  const { changedAt, isFinished, words: aboutAll, replies } = Object(sent);
  const replyTo = (id: string): { preference?: unknown; words?: unknown } =>
    Object(Array.isArray(replies) && replies.find((one) => Object(one).id === id));
  const comparisons = kept.comparisons.map((one) => {
    const own = replyTo(one.id);
    return { ...one, preference: inIds(own.preference, one), words: own.words as string };
  });
  return { ...kept, changedAt, isFinished, words: aboutAll, comparisons };
}

const choicesIn = ({ isFinished, comparisons = [] }: DesignAnswer): string =>
  JSON.stringify([isFinished, comparisons.map(({ id, preference }) => [id, preference])]);

export function refuseLateChoice(answer: DesignAnswer, before: DesignAnswer | undefined): void {
  if (before?.isFinished && choicesIn(answer) !== choicesIn(before)) {
    throw new Refusal(words.choicesAreFixed, forbidden);
  }
  const { comparisons = [] } = answer;
  if (answer.isFinished && answeredIn(comparisons) < comparisons.length) {
    throw new Refusal(words.stillOpen, forbidden);
  }
}
