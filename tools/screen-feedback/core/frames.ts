import type { Target } from "./generated/feedback-log.ts";

export type FramesAround = Exclude<NonNullable<Target["scope"]>, string>;
export type FrameHere = FramesAround[number];
export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}
export const outermost: Placed = { x: 0, y: 0, scale: 1 };
