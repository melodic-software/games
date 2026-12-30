import type { Values } from "@melodic-software/tuning-values/value.ts";

/** One set of values that was saved under a name. */
export interface SavedSet {
  readonly name: string;
  readonly values: Values;
}
/** Where sets are kept. The panel does not know where that is. */
export interface SetStore {
  /** Letters that fit in a name. */
  readonly longestName: number;
  list(subject: string): Promise<readonly SavedSet[]>;
  save(subject: string, set: SavedSet): Promise<unknown>;
}
