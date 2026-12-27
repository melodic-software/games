import type { ValueBook } from "@melodic-software/tuning-values/value-store.ts";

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
