import type { Question } from "../generated/feedback-request.ts";
import type { Fault, Mistake } from "../mistake.ts";

export type KindName = Question["kind"];
export type QuestionByKind = {
  readonly [Name in KindName]: Extract<Question, { readonly kind: Name }>;
};

export interface Given {
  readonly question: string;
  readonly answer?: string | number | readonly string[];
  readonly text?: string;
  readonly comments?: readonly { readonly text: string }[];
}

export interface RequestKind<Name extends KindName> {
  readonly mistakes: (question: QuestionByKind[Name]) => readonly Mistake[];
  readonly whyNotAnswered: (question: QuestionByKind[Name], given: Given) => Fault | undefined;
}
