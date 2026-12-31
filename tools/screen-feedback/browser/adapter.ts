import type { Box, Point } from "../core/shapes.ts";

export interface ObjectOnCanvas {
  readonly name: string;
  readonly box: Box;
}
export interface DrawnObjects {
  hitTest(point: Point): ObjectOnCanvas | undefined;
  getByName(name: string): ObjectOnCanvas | undefined;
}
/**
 * What an application may hand over as globalThis.screenFeedback, before or after the tool starts.
 * Points and boxes are in pixels of its window. "objects" are those that it draws on a canvas.
 * "screenshot" is the whole window as it is now, without what is private.
 */
export interface Adapter {
  pause?(): () => void;
  readonly objects?: DrawnObjects;
  screenshot?(): Promise<Blob>;
}
