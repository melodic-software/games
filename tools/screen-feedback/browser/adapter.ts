import type { Box, Point } from "../core/shapes.ts";

export interface DrawnObjects {
  hitTest(point: Point): { readonly name: string; readonly box: Box } | undefined;
  getByName(name: string): { readonly name: string; readonly box: Box } | undefined;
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
