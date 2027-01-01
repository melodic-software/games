import type { Plan } from "./plan.ts";

export type LetterPreference =
  { readonly says: "prefers"; readonly letter: string } | { readonly says: "no-difference" };
export interface BlindReply {
  readonly id: string;
  readonly preference: LetterPreference | null;
  readonly words: string;
}
export interface BlindAnswer {
  readonly changedAt: number;
  readonly isFinished: boolean;
  readonly replies: readonly BlindReply[];
  readonly words: string;
}
export interface RevealedOption {
  readonly letter: string;
  readonly name: string;
  readonly about: string;
}
export type Reveal = Readonly<Record<string, readonly RevealedOption[]>>;

export interface BlindOpening {
  readonly isBlind: true;
  readonly visit: number;
  readonly plan: Plan;
  readonly answer: BlindAnswer;
  readonly reveal?: Reveal;
}
export interface BlindSent {
  readonly visit: number;
  readonly knows: readonly number[];
  readonly answer: BlindAnswer;
}
export interface BlindReceipt {
  readonly isSaved: true;
  readonly reveal?: Reveal;
}

const firstLetter = "A".charCodeAt(0);
export const letterAt = (index: number): string => String.fromCharCode(firstLetter + index);

export const answeredIn = (all: readonly { readonly preference: unknown }[]): number =>
  all.filter(({ preference }) => preference !== null).length;
