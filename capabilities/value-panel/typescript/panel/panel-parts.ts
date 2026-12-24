import type { Values } from "../book/value.ts";
import type { ValueBook } from "../book/value-book.ts";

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
/** One part of a thing on the screen, and the values that shape it. */
export interface ShapedPart {
  readonly title: string;
  readonly subject: string;
  readonly ids: readonly string[];
}
/** What the pieces of one panel share. */
export interface PanelState {
  readonly book: ValueBook;
  subject: string;
  /** Set while only the values of one part are shown. */
  part: ShapedPart | undefined;
}
export interface PanelPiece {
  readonly node: HTMLElement;
  show(): void;
}
