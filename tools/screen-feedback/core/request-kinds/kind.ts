import type { Ask } from "../generated/feedback-request.ts";
import type { Fault, Mistake } from "../mistake.ts";

export type KindName = Ask["kind"];
export type AskByKind = { readonly [Name in KindName]: Extract<Ask, { readonly kind: Name }> };

export interface Given {
  readonly ask: string;
  readonly answer?: string | number | readonly string[];
  readonly words?: string;
  readonly comments?: readonly { readonly words: string }[];
}

export interface RequestKind<Name extends KindName> {
  readonly mistakes: (ask: AskByKind[Name]) => readonly Mistake[];
  readonly whyNotAnswered: (ask: AskByKind[Name], given: Given) => Fault | undefined;
}
