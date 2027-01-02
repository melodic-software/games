/** What the page and the program behind it say to each other. Generators appear only in NamedRound. */

export const verdicts = ["best", "usable", "rejected"] as const;
export type Verdict = (typeof verdicts)[number];

/** A person chooses a picture with one of the number keys from 1 on. */
export const mostPictures = 9;

/** What a person said about one picture so far. */
export interface Judged {
  /** Stays the same when the program starts again, so that a page which is still open saves the right picture. */
  readonly mark: string;
  readonly verdict?: Verdict | undefined;
  readonly note: string;
}
export interface Judgment {
  readonly pictures: readonly Judged[];
  readonly remark: string;
}
/** Which round it is, for a person. */
export interface Subject {
  /** Kind of picture, as the brief says it. */
  readonly kind: string;
  readonly kindInWords: string;
  readonly subject: string;
  /** Counts the rounds of the same brief. */
  readonly number: number;
}
interface Shown {
  readonly shape: number;
}
export interface RoundToJudge extends Subject, Judgment {
  readonly name: string;
  readonly words: string;
  /** How many generators gave less than they were asked for. */
  readonly missing: number;
  readonly pictures: readonly (Judged & Shown)[];
}
export interface Opening {
  readonly rounds: readonly RoundToJudge[];
  /** Where the module is that knows more lenses. */
  readonly lenses?: string | undefined;
}
export type NamedPicture = Judged &
  Shown & { readonly verdict: Verdict; readonly generator: string };
export interface NamedRound extends Subject {
  readonly remark: string;
  readonly pictures: readonly NamedPicture[];
}
