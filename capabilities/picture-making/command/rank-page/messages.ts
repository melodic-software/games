import type { Answer } from "./answer.ts";

/** What the page and the program behind it say to each other. Makers appear only in Reveal. */
export interface Opening {
  readonly visit: string;
  readonly sets: readonly {
    readonly pictures: readonly {
      readonly id: string;
      readonly shape: number;
    }[];
    readonly answer: Answer;
    readonly at: number;
  }[];
}
export interface ChangedSet {
  readonly set: number;
  readonly answer: Answer;
  readonly at: number;
}
export interface Saving {
  readonly visit: string;
  /** Counts up. A message that arrives after a newer one is ignored. */
  readonly turn: number;
  readonly changed: readonly ChangedSet[];
}
export interface RevealedPicture {
  readonly id: string;
  readonly maker: string;
  /** 1 is the best. 0 has no place. */
  readonly place: number;
  readonly favorite: boolean;
}
export interface RevealedSet {
  readonly name: string;
  readonly state: "done" | "skipped" | "begun";
  readonly pictures: readonly RevealedPicture[];
}
export interface Score {
  readonly maker: string;
  readonly shown: number;
  /** Kept where no other maker took part. That is no place. */
  readonly alone: number;
  readonly places: readonly number[];
  readonly refused: number;
  readonly favorites: number;
}
export interface Reveal {
  readonly sets: readonly RevealedSet[];
  readonly makers: readonly Score[];
}
