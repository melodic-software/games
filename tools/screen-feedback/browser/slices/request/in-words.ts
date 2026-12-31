import { readSetting } from "@melodic-software/tuning-values/value.ts";

import { type AnsweredAsk, type Answers, saidTo } from "#core/answering.ts";
import type { Ask, FeedbackRequest, Step } from "#core/generated/feedback-request.ts";
import type { Setting } from "#core/page-value.ts";

import { word } from "../../strings.ts";

export interface Line {
  readonly step: number;
  readonly name: string;
  readonly words: string;
}
type NumberOf = (comment: string) => number | undefined;

const answerIn = (ask: Ask, { answer }: Pick<AnsweredAsk, "answer">): string => {
  const chosen = [answer ?? []].flat();
  if (!("of" in ask)) {
    const unit = "unit" in ask && ask.unit ? ` ${ask.unit}` : "";
    return chosen.map((one) => `${one}${unit}`).join("");
  }
  return ask.of
    .filter(({ id }) => chosen.includes(id))
    .map(({ words }) => words)
    .join(", ");
};
const beginLarge = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

function wordsFor(ask: Ask, answers: Answers, numberOf: NumberOf): string {
  const isSkipped = answers.some((one) => "ask" in one && one.ask === ask.id && "isSkipped" in one);
  const said = saidTo(answers, ask.id);
  const { words, comments = [] } = said;
  const numbers = comments.flatMap((one) => numberOf(one) ?? []);
  const isChoice = "of" in ask;
  const chosen = answerIn(ask, said) || (isChoice ? word("request.noOption") : "");
  const own = words && word(isChoice ? "request.inYourWords" : "request.quoted", { words });
  const parts = [
    isSkipped ? word("request.skipped") : chosen,
    own,
    numbers.length > 0 ? word("request.seeComment", { numbers: numbers.join(", ") }) : "",
  ];
  return beginLarge(parts.filter(Boolean).join("; "));
}

function linesForValues(
  { values = {} }: FeedbackRequest,
  { tunes }: Pick<Step, "tunes">,
  answers: Answers,
): Omit<Line, "step">[] {
  const tuned = answers.flatMap((one) => ("tuned" in one ? one.tuned : []));
  return (tunes ?? []).flatMap((id) => {
    const { [id]: value } = values;
    if (!value) {
      return [];
    }
    const { css: _, ...others } = value;
    const change = tuned.find((one) => one.value === id);
    const read = (setting: Setting): string =>
      readSetting({ ...others, group: "", now: value.start }, setting);
    return [
      { name: value.label, words: change ? changeInWords(change, read) : word("request.skipped") },
    ];
  });
}
const changeInWords = (
  { from, to }: { readonly from: Setting; readonly to: Setting },
  read: (setting: Setting) => string,
): string =>
  from === to
    ? word("request.kept", { setting: read(to) })
    : word("request.tuned", { to: read(to), from: read(from) });

export const linesOf = (request: FeedbackRequest, answers: Answers, numberOf: NumberOf): Line[] =>
  request.steps.flatMap((step, index) => {
    const asks: readonly Ask[] = step.asks ?? [];
    const isAlone = asks.length === 1;
    return [
      ...asks.map((ask) => ({
        name: (isAlone && step.title) || ask.question,
        words: wordsFor(ask, answers, numberOf),
      })),
      ...linesForValues(request, step, answers),
    ].map((line) => ({ step: index, ...line }));
  });

const mostLettersOfAnswer = 24;

function answersInWords(request: FeedbackRequest, answers: Answers): string {
  const said = answers.filter((one) => !("isSkipped" in one));
  const [first, ...others] = said;
  if (!first || others.length > 0) {
    return said.length === 0 ? "" : word("request.answers", { count: said.length });
  }
  const ask = request.steps
    .flatMap(({ asks }): readonly Ask[] => asks ?? [])
    .find(({ id }) => "ask" in first && id === first.ask);
  const { words } = saidTo(answers, ask?.id ?? "");
  const answer = ask && request.steps.length === 1 ? answerIn(ask, saidTo(answers, ask.id)) : "";
  const isShort = answer !== "" && answer.length <= mostLettersOfAnswer;
  const named = isShort ? word("request.quoted", { words: answer }) : word("request.oneAnswer");
  if (words && !answer && request.steps.length === 1) {
    return word("request.onlyWords");
  }
  return words && isShort ? word("request.withWords", { answer: named }) : named;
}
export function whatGoesOut(
  request: FeedbackRequest,
  answers: Answers,
  { comments, questions }: { readonly comments: number; readonly questions: number },
): string {
  const counted = (count: number, one: "request.oneComment" | "request.oneQuestion"): string => {
    const more = one === "request.oneComment" ? "request.comments" : "request.questions";
    return count < 2 ? (count === 1 ? word(one) : "") : word(more, { count });
  };
  const parts = [
    answersInWords(request, answers),
    counted(comments, "request.oneComment"),
    counted(questions, "request.oneQuestion"),
  ].filter(Boolean);
  const last = parts.pop() ?? word("request.noAnswer");
  return parts.length === 0 ? last : word("request.and", { first: parts.join(", "), last });
}
