import type { Box, Point } from "../core/shapes.ts";

export interface Thing {
  readonly name: string;
  readonly box: Box;
}
export interface Things {
  at(point: Point): Thing | undefined;
  find(name: string): Thing | undefined;
}
/**
 * What an application may hand over as globalThis.screenFeedback, before or after the tool starts.
 * Points and boxes are in pixels of its window. "things" are those that it draws on a canvas.
 * "picture" is the whole window as it is now, without what is private.
 */
export interface Place {
  hold?(): () => void;
  readonly things?: Things;
  picture?(): Promise<Blob>;
}
