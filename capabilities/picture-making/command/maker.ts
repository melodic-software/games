export interface Order {
  readonly words: string;
  /** Width to height, such as 3:2. */
  readonly shape: string;
  /** Pictures to look at, in the order that the words count them. */
  readonly references: readonly string[];
  /** Empty, and deleted afterwards. */
  readonly workFolder: string;
  /** Stop when this says so. */
  readonly signal: AbortSignal;
}

export interface Made {
  readonly file: string;
  /** What the picture was made from, when that can be edited. */
  readonly source?: string;
  /** Program, version and kind of account. */
  readonly origin: string;
  /** What the terms of the maker say about using the picture. */
  readonly terms: string;
}

/** Any other tool, by name. */
export interface Doors {
  call(tool: string, given: Record<string, unknown>): Promise<unknown>;
}

/**
 * A file in makers/ exports these three, and nothing else in this part knows it. It must refuse when
 * a picture would cost money.
 */
export interface Maker {
  /** The name of its file. */
  readonly name: string;
  /** The most pictures it can be given to look at. 0 when it takes only words. */
  readonly looksAt: number;
  make(order: Order, doors: Doors): Promise<Made>;
}

export class OutOfUsage extends Error {}

/** Something has to be installed or signed in first. */
export class MissingHere extends Error {
  readonly exitCode = 3;
}
