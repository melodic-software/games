import type { Target } from "./generated/feedback-log.ts";

export type FramesAround = Exclude<NonNullable<Target["scope"]>, string>;
export type FrameHere = FramesAround[number];
