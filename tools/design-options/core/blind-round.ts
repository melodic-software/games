import type { Opening, Sent } from "./plan.ts";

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
  readonly aboutAt?: Readonly<Record<string, string>>;
  readonly doubt: string;
}
export type Reveal = Readonly<Record<string, readonly RevealedOption[]>>;

export interface BlindOpening extends Pick<Opening, "visit" | "edition" | "plan"> {
  readonly isBlind: true;
  readonly answer: BlindAnswer;
  readonly reveal?: Reveal;
}
export interface BlindSent extends Pick<Sent, "visit" | "edition" | "knows"> {
  readonly round: string;
  readonly answer: BlindAnswer;
}
export interface BlindReceipt {
  readonly isSaved: true;
  readonly reveal?: Reveal;
}

export const answeredIn = (all: readonly { readonly preference: unknown }[]): number =>
  all.filter(({ preference }) => preference !== null).length;

/** Tells a page why it is over. What follows names its round, its edition and its visit. */
export const replacedAddress = "/replaced/";
/** Tells a page that waits for a file when one has changed. */
export const filesAddress = "/files";
