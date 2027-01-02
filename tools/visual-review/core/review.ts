export const schemes = ["light", "dark", "forced"] as const;
/** The colors a picture was taken in. "forced" is the contrast mode of the computer. */
export type Scheme = (typeof schemes)[number];
/** A part of a picture, in its own pixels. */
export interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** The addresses of the same picture before and after. One of them is missing for a new or a removed one. */
export interface Pair {
  readonly scheme?: Scheme | undefined;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}
export interface Change {
  readonly picture: string;
  readonly title: string;
  readonly words: string;
  /** Where to look, if the change is small. */
  readonly area?: Area | undefined;
  readonly pairs: readonly Pair[];
}
export interface Review {
  readonly title: string;
  /** False for pictures that are shown by themselves, without any from before a change. */
  readonly isCompared: boolean;
  readonly changes: readonly Change[];
}
