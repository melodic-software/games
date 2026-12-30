import type { FrameMark, PersonSession, Push, Writing } from "./contracts.ts";
import type { Comment, Reply, Spot } from "./generated/feedback-log.ts";
import type { Reason } from "./refused.ts";

/** The element that shows a document in a frame, with the frames around it. */
export type FrameAround = Exclude<NonNullable<Spot["scope"]>, string>;
export type FrameHere = Omit<FrameAround, "scope">;

/** The box is where the document of the mark sees it. Whoever knows where that document is turns it into one of the page. */
export interface MadeHere extends FrameMark {
  readonly windowWidth: number;
}
/** What a document of the page asks for. One that is late was there before the tool, so its scripts hear the keys first. */
export type Asked =
  | { readonly type: "open"; readonly isLate: boolean }
  | { readonly type: "used" }
  | { readonly type: "writing"; readonly writing?: Writing }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "mark"; readonly made: MadeHere }
  | { readonly type: "keep"; readonly item: Comment | Reply }
  | { readonly type: "drop"; readonly id: string }
  | { readonly type: "send"; readonly ids: readonly string[] };
/** Each request gets an outcome, so a document knows whether anybody is there. */
export type FromDocument = Asked & { readonly request: number };

export type Outcome =
  | { readonly isDone: true }
  | {
      readonly isDone: false;
      readonly refused?: { readonly reason: Reason; readonly about: string };
    };
/** What a document is told. A frame also learns which frame it is. */
export type ToDocument =
  | { readonly type: "push"; readonly push: Push }
  | {
      readonly type: "outcome";
      readonly request: number;
      readonly outcome: Outcome;
    }
  | { readonly type: "frame"; readonly scope: FrameAround };

/** Made anew for each session, so a page cannot know them. */
export interface Names {
  /** The function that takes what a document asks for. */
  readonly ask: string;
  /** The function that hears the rest. */
  readonly hear: string;
  /** The event that stops and continues the world of the page. */
  readonly world: string;
}
/** What a document of the page may call. */
export interface DocumentSession extends Omit<PersonSession, "note" | "passMark"> {
  passMark(made: MadeHere): void;
}

/** What a tool did not get rid of before it left. */
export interface LeftBehind {
  readonly unsaved: readonly (Comment | Reply)[];
  readonly writing?: Writing;
}
/**
 * Stands in the world of the tool under one name that never changes. The page does not see that
 * world, but the program and the tool of a later session do.
 */
export interface ToolInPage {
  /** Takes it off the page. The tool of the next session goes on with what is left. */
  leave(): LeftBehind;
  describeFrame(element: Element): FrameHere;
}
export const nameOfTool = "screenFeedbackTool";
