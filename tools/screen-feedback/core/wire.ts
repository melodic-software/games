import type {
  FrameMark,
  FrameStyle,
  MovedMark,
  PersonSession,
  Places,
  Push,
  Writing,
} from "./contracts.ts";
import type { Comment, Reply, Target } from "./generated/feedback-log.ts";
import type { Reason } from "./refused.ts";
import type { Size } from "./shapes.ts";

export type FramesAround = Exclude<NonNullable<Target["scope"]>, string>;
export type FrameHere = FramesAround[number];

export interface MadeHere extends Omit<FrameMark, "from" | "frame"> {
  readonly window: Size;
}
export interface MovedHere extends MovedMark {
  readonly windowWidth: number;
}
export type Asked =
  | { readonly type: "open"; readonly isLate: boolean }
  | { readonly type: "used" }
  | { readonly type: "check" }
  | { readonly type: "writing"; readonly writing?: Writing }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "mark"; readonly made: MadeHere }
  | { readonly type: "moved"; readonly moved: MovedHere }
  | { readonly type: "frame-moved" }
  | { readonly type: "style"; readonly shown: FrameStyle }
  | { readonly type: "places"; readonly places: Places }
  | { readonly type: "go-to"; readonly target: string }
  | { readonly type: "set"; readonly name: string; readonly value?: unknown }
  | { readonly type: "keep"; readonly item: Comment | Reply }
  | { readonly type: "drop"; readonly id: string }
  | {
      readonly type: "keep-file";
      readonly id: string;
      readonly name: string;
      readonly bytes: number;
    }
  | { readonly type: "read-file"; readonly id: string }
  | { readonly type: "picture"; readonly withMarks: boolean }
  | { readonly type: "send"; readonly ids: readonly string[] };
export interface FilePiece {
  readonly type: "file-piece";
  readonly id: string;
  readonly name: string;
  readonly from: number;
  readonly bytes: number;
  readonly content: string;
}
export type FromDocument = Asked & { readonly request: string };

export interface Done {
  readonly isDone: true;
  readonly content?: string;
}
export type Outcome =
  | Done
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
export interface DocumentSession
  extends Omit<PersonSession, "passMark" | "passMoved" | "keepFile" | "readFile"> {
  passMark(made: MadeHere): void;
  used(): void;
  check(): void;
  passMoved(moved: MovedHere): Promise<void>;
  keepFile(id: string, file: UnstoredFile): Promise<void>;
  readFile(id: string): Promise<Blob | undefined>;
}
export interface UnstoredFile {
  readonly name: string;
  readonly content: Blob | Promise<Blob>;
}

export interface LeftBehind {
  readonly unsaved: readonly (Comment | Reply)[];
  readonly writing?: Writing;
  readonly unstored: ReadonlyMap<string, UnstoredFile>;
}
export interface ToolInPage {
  leave(): LeftBehind | undefined;
  describeFrame(element: Element): FrameHere;
  isHere(): boolean;
  contentOf(id: string): Blob | undefined;
  addClosedRoot(root: ShadowRoot): void;
  hide(withMarks: boolean): Promise<boolean>;
  show(): boolean;
}
export const nameOfTool = "screenFeedbackTool";
export const nameOfVersion = "screen-feedback-version-";
