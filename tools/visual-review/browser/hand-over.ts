import type { Look } from "@melodic-software/image-comparison";

import type { Scheme } from "../core/review.ts";
import type { Showing } from "./viewer.ts";

export interface Seen {
  readonly picture: string;
  readonly scheme?: Scheme | undefined;
  readonly showing: Showing;
  readonly look: Look;
}
interface Given {
  readonly read: () => { readonly description: string; readonly now: Seen };
  readonly restore: (seen: Seen) => Promise<void>;
}

/** Gives the feedback tool the colors of the page, which it would else take from the pictures. */
export function lendColors(panel: Element): void {
  const { backgroundColor, color } = getComputedStyle(panel);
  const { style } = document.documentElement;
  style.setProperty("--feedback-background", backgroundColor);
  style.setProperty("--feedback-text", color);
}

/** Lets the feedback tool store with each comment what was seen, and bring it back. */
export function handOver(state: Given): void {
  Object.assign(globalThis, { screenFeedback: { state } });
}
