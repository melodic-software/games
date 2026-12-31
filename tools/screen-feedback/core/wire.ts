import type { FrameMark, FrameStyle, MovedMark, PersonSession, Places, Push } from "./contracts.ts";
import type { Edit } from "./edit.ts";
import type { Target } from "./generated/feedback-log.ts";
import type { Reason } from "./refused.ts";

export type FramesAround = Exclude<NonNullable<Target["scope"]>, string>;
export type FrameHere = FramesAround[number];

export interface MadeHere extends FrameMark {
  readonly windowWidth: number;
}
export interface MovedHere extends MovedMark {
  readonly windowWidth: number;
}
export type Asked =
  | { readonly type: "open"; readonly isLate: boolean }
  | { readonly type: "used" }
  | { readonly type: "check" }
  | { readonly type: "writing"; readonly writing?: Edit }
  | { readonly type: "unsaved"; readonly unsaved: readonly Edit[] }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "hide"; readonly comments: readonly string[] }
  | { readonly type: "mark"; readonly made: MadeHere }
  | { readonly type: "moved"; readonly moved: MovedHere }
  | { readonly type: "frame-moved" }
  | { readonly type: "style"; readonly shown: FrameStyle }
  | { readonly type: "places"; readonly places: Places }
  | { readonly type: "go-to"; readonly target: string }
  | { readonly type: "set"; readonly name: string; readonly value?: unknown }
  | { readonly type: "keep"; readonly edit: Edit }
  | { readonly type: "drop"; readonly edit: Edit }
  | { readonly type: "send"; readonly ids: readonly string[] }
  | { readonly type: "withdraw"; readonly id: string }
  | { readonly type: "clear" };
export type FromDocument = Asked & { readonly request: string };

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
      readonly request: string;
      readonly outcome: Outcome;
    }
  | { readonly type: "frame"; readonly scope: FramesAround };

export interface Names {
  readonly ask: string;
  readonly hear: string;
  readonly world: string;
}
export interface DocumentSession extends Omit<PersonSession, "passMark" | "passMoved" | "loaded"> {
  passMark(made: MadeHere): void;
  used(): void;
  check(): void;
  passMoved(moved: MovedHere): Promise<void>;
}

export interface LeftBehind {
  readonly unsaved: readonly Edit[];
  readonly writing?: Edit;
}
export interface ToolInPage {
  leave(): LeftBehind | undefined;
  describeFrame(element: Element): FrameHere;
  isHere(): boolean;
}
export const nameOfTool = "screenFeedbackTool";
export const nameOfVersion = "screen-feedback-version-";
