/** What a person chose for the makers. A maker leaves out what does not concern it. */
export interface MakerSettings {
  /** The model of each maker, by the name of the maker. One that is not named chooses itself. */
  readonly models: Readonly<Record<string, string>>;
  /** Percent of a weekly allowance that no picture may touch. */
  readonly weekMustStay: number;
  /** Whether a maker also deletes the conversation that it began for a picture. */
  readonly forget: boolean;
  /** How often a maker that looks at its own picture does so, and makes it again. */
  readonly looks: number;
}

export interface Order {
  readonly words: string;
  /** Width to height, such as 3:2. */
  readonly shape: string;
  /** Pictures to look at, in the order that the words count them. They lie in the work folder. */
  readonly references: readonly string[];
  readonly model?: string;
  readonly weekMustStay: number;
  readonly forget: boolean;
  readonly looks: number;
  /** Holds the references and nothing else, and is deleted afterwards. */
  readonly workFolder: string;
  /** Stop when this says so. */
  readonly signal: AbortSignal;
  /** Epoch milliseconds when the signal will abort, when known. */
  readonly deadline?: number;
}

export interface Made {
  readonly file: string;
  /** What the picture was made from, when that can be edited. */
  readonly source?: string;
  /** Program, version and kind of account. */
  readonly origin: string;
  /** What the terms of the maker say about using the picture. */
  readonly terms: string;
  /** Percent of the week that was left before, when the program says it. */
  readonly weekLeft?: number;
}

export const millisecondsPerSecond = 1000;

/** Every maker says the shape in the same words, because an option alone is not always followed. */
export const wordsWithShape = ({ words, shape }: Pick<Order, "words" | "shape">): string =>
  `Image shape: exactly ${shape}.\n\n${words}`;

/** Any other tool, by name. */
export interface Doors {
  call(tool: string, given: Record<string, unknown>): Promise<unknown>;
}

/**
 * A file in providers/ exports these three, and nothing else in this part knows it. It must refuse when
 * a picture would cost money.
 */
export interface Maker {
  /** The name of its file. */
  readonly name: string;
  /** The most pictures it can be given to look at. 0 when it takes only words. */
  readonly looksAt: number;
  /** How many sequential passes this maker runs for these settings, when more than one. */
  readonly passesFor?: (settings: MakerSettings) => number;
  make(order: Order, doors: Doors): Promise<Made>;
}

export class OutOfUsage extends Error {}

/** Something has to be installed or signed in first. */
export class MissingHere extends Error {
  readonly exitCode = 3;
}
