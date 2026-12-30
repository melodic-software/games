import type { FeedbackSettings } from "../core/generated/feedback-settings.ts";

/**
 * What a page may hand over, at any time: `globalThis.screenFeedback = { hold, settings }`. All of it
 * is optional. A new assignment takes the place of the one before.
 */
export interface Place {
  /** Stops the world of a game or an animation. The result lets it go on. */
  hold?(): () => void;
  /** What the page asks for. A person can still choose something else. */
  readonly settings?: FeedbackSettings;
}
