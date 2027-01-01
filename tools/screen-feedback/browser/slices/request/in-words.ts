import { readSetting } from "@melodic-software/tuning-values/value.ts";

import { type AnsweredQuestion, type Answers, saidTo } from "#core/answering.ts";
import type { FeedbackRequest, Question, Step } from "#core/generated/feedback-request.ts";
import type { Setting } from "#core/page-value.ts";

import { word } from "../../strings.ts";

export interface Line {
  readonly step: number;
  readonly name: string;
  readonly words: string;
  readonly isAnswered: boolean;
}
type NumberOf = (comment: string) => number | undefined;

const answerIn = (question: Question, { answer }: Pick<AnsweredQuestion, "answer">): string => {
  const chosen = [answer ?? []].flat();
  if (!("options" in question)) {
    const unit = "unit" in question && question.unit ? ` ${question.unit}` : "";
    return chosen.map((one) => `${one}${unit}`).join("");
  }
  return question.options
    .filter(({ id }) => chosen.includes(id))
    .map(({ label }) => label)
    .join(", ");
};
const beginLarge = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

function wordsFor(question: Question, answers: Answers, numberOf: NumberOf): string {
  const isSkipped = answers.some(
    (one) => "question" in one && one.question === question.id && "isSkipped" in one,
  );
  const said = saidTo(answers, question.id);
  const { text: words, comments = [] } = said;
  const numbers = comments.flatMap((one) => numberOf(one) ?? []);
  const isChoice = "options" in question;
  const chosen = answerIn(question, said) || (isChoice ? word("request.noOption") : "");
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
      {
        name: value.label,
        words: change ? changeInWords(change, read) : word("request.skipped"),
        isAnswered: change !== undefined,
      },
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
    const questions: readonly Question[] = step.questions ?? [];
    const isAlone = questions.length === 1;
    return [
      ...questions.map((question) => ({
        name: (isAlone && step.title) || question.question,
        words: wordsFor(question, answers, numberOf),
        isAnswered: Object.keys(saidTo(answers, question.id)).length > 0,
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
  const question = request.steps
    .flatMap(({ questions }): readonly Question[] => questions ?? [])
    .find(({ id }) => "question" in first && id === first.question);
  const { text: words } = saidTo(answers, question?.id ?? "");
  const answer =
    question && request.steps.length === 1 ? answerIn(question, saidTo(answers, question.id)) : "";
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
