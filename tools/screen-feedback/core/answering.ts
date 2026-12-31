import type { Ask, FeedbackRequest, Step } from "./generated/feedback-request.ts";
import type { Setting } from "./page-value.ts";
import type { Given } from "./request-kinds/kind.ts";
import { optionWithUnmetNeed } from "./request-kinds/options.ts";
import { kindOf } from "./request-kinds.ts";
import { type AnswerToRequest, eachAlone, newestAnswers } from "./response.ts";

export type Answers = readonly AnswerToRequest[];
export type AnsweredAsk = Exclude<
  Extract<AnswerToRequest, { readonly ask: string }>,
  { readonly isSkipped: true }
>;
export type Said = Omit<AnsweredAsk, "ask">;
export type Change = { readonly [Name in keyof Said]?: Said[Name] | undefined };
export type Settings = Readonly<Record<string, Setting>>;
type WordsIn = (comment: string) => string;

const asksIn = ({ asks }: Step): readonly Ask[] => asks ?? [];
const tunesIn = ({ tunes }: Step): readonly string[] => tunes ?? [];
const alone = (answers: Answers): ReadonlyMap<string, AnswerToRequest> =>
  new Map(answers.flatMap(eachAlone));

function commentsOfSkipped(answers: Answers, ask: string): Pick<AnsweredAsk, "comments"> {
  const skipped = answers.find((one) => "ask" in one && one.ask === ask);
  return skipped && "comments" in skipped && skipped.comments ? { comments: skipped.comments } : {};
}
export function saidTo(answers: Answers, ask: string): Said {
  const { ask: _, ...said }: AnsweredAsk = answers
    .filter((one) => "ask" in one)
    .find((one) => one.ask === ask && !("isSkipped" in one)) ?? {
    ask,
    ...commentsOfSkipped(answers, ask),
  };
  return said;
}
export function withSaid(answers: Answers, ask: string, change: Change): AnswerToRequest[] {
  const { answer, words = "", comments = [] } = { ...saidTo(answers, ask), ...change };
  const [first, ...rest] = comments;
  const said: Said = {
    ...(answer !== undefined && { answer }),
    ...(words.trim() !== "" && { words }),
    ...(first !== undefined && { comments: [first, ...rest] }),
  };
  const others = answers.filter((one) => !("ask" in one && one.ask === ask));
  return Object.keys(said).length > 0 ? [...others, { ask, ...said }] : others;
}
export const withoutComments = (
  answers: Answers,
  isGone: (comment: string) => boolean,
): AnswerToRequest[] =>
  answers.flatMap((one): AnswerToRequest[] => {
    if (!("comments" in one && one.comments?.some(isGone))) {
      return [one];
    }
    const { comments, ...others } = one;
    const [first, ...rest] = comments.filter((comment) => !isGone(comment));
    if (first !== undefined) {
      return [{ ...others, comments: [first, ...rest] }];
    }
    return Object.keys(others).length > 1 ? [others] : [];
  });
export const withTuned = (
  answers: Answers,
  value: string,
  [from, to]: readonly [Setting, Setting],
): AnswerToRequest[] => newestAnswers([...answers, { tuned: [{ value, from, to }] }]);

export function givenTo(answers: Answers, { id }: Ask, wordsIn: WordsIn): Given {
  const { comments, ...said } = saidTo(answers, id);
  return {
    ask: id,
    ...said,
    ...(comments && { comments: comments.map((one) => ({ words: wordsIn(one) })) }),
  };
}
const isTuned = (answers: Answers, value: string): boolean =>
  answers.some((one) => "tuned" in one && one.tuned.some((tuned) => tuned.value === value));
const isAnswered = (answers: Answers, ask: Ask, wordsIn: WordsIn): boolean =>
  kindOf(ask).whyNotAnswered(ask, givenTo(answers, ask, wordsIn)) === undefined;

export interface Progress {
  readonly answered: number;
  readonly all: number;
}
export function progressIn(step: Step, answers: Answers, wordsIn: WordsIn): Progress {
  const [asks, tunes] = [asksIn(step), tunesIn(step)];
  return {
    answered:
      asks.filter((ask) => isAnswered(answers, ask, wordsIn)).length +
      tunes.filter((value) => isTuned(answers, value)).length,
    all: asks.length + tunes.length,
  };
}

export type Missing =
  | { readonly is: "words" | "mark"; readonly ask: string; readonly option: string }
  | { readonly is: "options"; readonly ask: string; readonly least: number }
  | { readonly is: "everything" };

function halfAnswered(ask: Ask, given: Given): Missing | undefined {
  if (!("of" in ask) || given.answer === undefined) {
    return undefined;
  }
  const chosen = [given.answer].flat().map(String);
  const option = optionWithUnmetNeed(ask.of, chosen, given);
  if (option?.needs) {
    return { is: option.needs, ask: ask.id, option: option.words };
  }
  const { least = 1 } = "least" in ask ? ask : {};
  return { is: "options", ask: ask.id, least };
}
export function missingIn(step: Step, answers: Answers, wordsIn: WordsIn): Missing | undefined {
  for (const ask of asksIn(step)) {
    const half = isAnswered(answers, ask, wordsIn)
      ? undefined
      : halfAnswered(ask, givenTo(answers, ask, wordsIn));
    if (half) {
      return half;
    }
  }
  const { answered, all } = progressIn(step, answers, wordsIn);
  return all > 0 && answered === 0 ? { is: "everything" } : undefined;
}

const skippedAsk = (answers: Answers, { id }: Ask): AnswerToRequest => {
  const { comments } = saidTo(answers, id);
  return { ask: id, isSkipped: true, ...(comments && { comments }) };
};
const skipping = (
  answers: Answers,
  asks: readonly Ask[],
  tunes: readonly string[],
): AnswerToRequest[] =>
  newestAnswers([
    ...answers,
    ...asks.map((ask) => skippedAsk(answers, ask)),
    ...tunes.map((value): AnswerToRequest => ({ value, isSkipped: true })),
  ]);
export const skipped = (step: Step, answers: Answers): AnswerToRequest[] =>
  skipping(answers, asksIn(step), tunesIn(step));
export const withRestSkipped = (
  step: Step,
  answers: Answers,
  wordsIn: WordsIn,
): AnswerToRequest[] =>
  skipping(
    answers,
    asksIn(step).filter((ask) => !isAnswered(answers, ask, wordsIn)),
    tunesIn(step).filter((value) => !isTuned(answers, value)),
  );

const placesIn = (step: Step): string[] => [
  ...asksIn(step).map(({ id }) => `ask ${id}`),
  ...tunesIn(step).map((value) => `value ${value}`),
];
export function stepToGoOn({ steps }: FeedbackRequest, answers: Answers): number {
  const known = alone(answers);
  if (known.size === 0) {
    return 0;
  }
  const next = steps.findIndex((step) => placesIn(step).some((place) => !known.has(place)));
  return next < 0 ? steps.length : next;
}

const takenBack = (one: AnswerToRequest): AnswerToRequest[] => {
  if ("isSkipped" in one) {
    return [];
  }
  return "tuned" in one
    ? one.tuned.map(({ value }) => ({ value, isSkipped: true }))
    : [{ ask: one.ask, isSkipped: true }];
};
export function onlyNew(sent: Answers, now: Answers): AnswerToRequest[] {
  const [before, after] = [alone(sent), alone(now)];
  const changed = [...after].filter(
    ([place, answer]) => JSON.stringify(before.get(place)) !== JSON.stringify(answer),
  );
  const gone = [...before].filter(([place]) => !after.has(place));
  return newestAnswers([
    ...changed.map(([, answer]) => answer),
    ...gone.flatMap(([, answer]) => takenBack(answer)),
  ]);
}

export function askForComment(step: Step, isOnPage: boolean): string | undefined {
  const asks = asksIn(step);
  const [only, ...others] = asks;
  if (only && others.length === 0) {
    return only.id;
  }
  const [forMark, ...more] = asks.filter(({ kind }) => kind === "mark");
  return isOnPage && more.length === 0 ? forMark?.id : undefined;
}

export const withComments = (
  step: Step,
  answers: Answers,
  fresh: readonly { readonly id: string; readonly isOnPage: boolean }[],
): Answers =>
  fresh.reduce<Answers>((now, { id, isOnPage }) => {
    const ask = askForComment(step, isOnPage);
    if (ask === undefined) {
      return now;
    }
    const comments: readonly string[] = saidTo(now, ask).comments ?? [];
    const [first = id, ...rest] = comments.includes(id) ? comments : [...comments, id];
    return withSaid(now, ask, { comments: [first, ...rest] });
  }, answers);

function chosenIn(step: Step, answers: Answers): (Settings | undefined)[] {
  return asksIn(step).flatMap((ask) => {
    const chosen = [saidTo(answers, ask.id).answer ?? []].flat();
    return "of" in ask
      ? ask.of.filter(({ id }) => chosen.includes(id)).map(({ sets }) => sets)
      : [];
  });
}
export function settingsOnPage(
  { values = {}, steps }: FeedbackRequest,
  answers: Answers,
  at: number,
): Settings {
  const start = Object.entries(values).map(([id, value]) => [id, value.start]);
  const chosen = steps.flatMap((step, index) => [
    index <= at ? step.sets : undefined,
    ...chosenIn(step, answers),
  ]);
  const tuned = answers.flatMap((one) =>
    "tuned" in one ? one.tuned.map(({ value, to }) => [value, to]) : [],
  );
  return Object.assign(Object.fromEntries(start), ...chosen, Object.fromEntries(tuned));
}
