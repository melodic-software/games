import type { FrameMark, PersonSession, Push } from "./contracts.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import type { Reason } from "./refused.ts";

/** The box is where the document of the mark sees it. Whoever knows where that document is turns it into one of the page. */
export interface MadeHere extends FrameMark {
  readonly windowWidth: number;
}
/** What a document of the page asks for. A request with a number gets an outcome. */
export type FromDocument =
  | { readonly type: "open" | "open-editor" | "close-editor" | "used" }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "mark"; readonly made: MadeHere }
  | {
      readonly type: "keep";
      readonly request: number;
      readonly item: Comment | Reply;
    }
  | { readonly type: "drop"; readonly request: number; readonly id: string }
  | {
      readonly type: "send";
      readonly request: number;
      readonly ids: readonly string[];
    };

export type Outcome =
  | { readonly isDone: true }
  | {
      readonly isDone: false;
      readonly refused?: { readonly reason: Reason; readonly about: string };
    };
export type ToDocument =
  | { readonly type: "push"; readonly push: Push }
  | {
      readonly type: "outcome";
      readonly request: number;
      readonly outcome: Outcome;
    }
  | { readonly type: "leave" };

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
