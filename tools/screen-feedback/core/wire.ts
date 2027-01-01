import type { Item } from "./annotation.ts";
import type { ThemeChange } from "./change-themes.ts";
import type { FilterName, SortingName } from "./comment-list.ts";
import type { FrameMark, MovedMark, Passed, PersonSession, Places, Push } from "./contracts.ts";
import type { Edit } from "./edit.ts";
import type { FrameHere, FramesAround } from "./frames.ts";
import type { Response } from "./generated/feedback-log.ts";
import type { Breadcrumb } from "./recent.ts";
import type { Reason } from "./refused.ts";
import type { Selectors } from "./selectors.ts";
import type { Size } from "./shapes.ts";

export interface MadeHere extends Omit<FrameMark, "from" | "frame"> {
  readonly viewport: Size;
}
interface MovedHere extends MovedMark {
  readonly viewportWidth: number;
}
export type Asked =
  | { readonly type: "open"; readonly isLate: boolean }
  | { readonly type: "used" }
  | { readonly type: "check" }
  | { readonly type: "writing"; readonly writing?: Edit }
  | { readonly type: "unsaved"; readonly unsaved: readonly Edit[] }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "breadcrumb"; readonly breadcrumb: Breadcrumb }
  | { readonly type: "typed"; readonly words: readonly string[] }
  | { readonly type: "hide"; readonly comments: readonly string[] }
  | { readonly type: "filter"; readonly filter: FilterName }
  | { readonly type: "sorting"; readonly sorting: SortingName }
  | { readonly type: "read"; readonly comment: string; readonly time: string }
  | { readonly type: "mark"; readonly made: MadeHere }
  | { readonly type: "moved"; readonly moved: MovedHere }
  | { readonly type: "pass"; readonly push: Passed }
  | { readonly type: "places"; readonly places: Places }
  | { readonly type: "set"; readonly name: string; readonly value?: unknown }
  | { readonly type: "themes"; readonly change: ThemeChange }
  | { readonly type: "keep"; readonly edit: Edit<Item> }
  | { readonly type: "drop"; readonly edit: Edit<Item> }
  | {
      readonly type: "keep-file";
      readonly id: string;
      readonly name: string;
      readonly bytes: number;
    }
  | { readonly type: "read-file"; readonly id: string }
  | { readonly type: "zoom" }
  | { readonly type: "picture"; readonly withMarks: boolean }
  | { readonly type: "send"; readonly ids: readonly string[] }
  | { readonly type: "withdraw"; readonly id: string }
  | { readonly type: "clear" };
export type Choice = Extract<Asked, { readonly type: "filter" | "hide" | "set" | "sorting" }>;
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
  readonly theme?: string;
}
export type Outcome =
  | Done
  | {
      readonly isDone: false;
      readonly refused?: { readonly reason: Reason; readonly about: string };
    };
export type ToDocument =
  | { readonly type: "push"; readonly push: Push }
  | { readonly type: "outcome"; readonly request: string; readonly outcome: Outcome }
  | { readonly type: "frame"; readonly scope: FramesAround };

export interface Names {
  readonly ask: string;
  readonly hear: string;
  readonly world: string;
}
export interface DocumentSession
  extends Omit<
    PersonSession,
    "isRecorded" | "tellHappened" | "passMark" | "passMoved" | "loaded" | "keepFile" | "readFile"
  > {
  tellBreadcrumb(breadcrumb: Breadcrumb): void;
  tellTyped?(words: readonly string[]): void;
  passMark(made: MadeHere): void;
  used(): void;
  unanswered(): readonly Choice[];
  askAgain(choices: readonly Choice[]): void;
  passMoved(moved: MovedHere): Promise<void>;
  keepFile(id: string, file: UnstoredFile): Promise<void>;
  readFile(id: string): Promise<Blob | undefined>;
}
export interface UnstoredFile {
  readonly name: string;
  readonly content: Blob | Promise<Blob>;
}

export type Described = readonly (Selectors | null)[];

export interface LeftBehind {
  readonly unsaved: readonly Edit[];
  readonly responses?: readonly Edit<Response>[];
  readonly writing?: Edit;
  readonly unstored: ReadonlyMap<string, UnstoredFile>;
  readonly toSend?: readonly string[];
  readonly choices?: readonly Choice[];
}
export interface ToolInPage {
  leave(): LeftBehind | undefined;
  describeFrame(element: Element): FrameHere;
  elementAt(selector: string): Element | null;
  describeThings(all: readonly Selectors[], patience: number): Promise<Described>;
  isHere(): boolean;
  contentOf(id: string): Blob | undefined;
  typedNow(): string[];
  addClosedRoot(root: ShadowRoot): void;
  hide(withMarks: boolean): Promise<boolean>;
  show(): boolean;
}
export const nameOfLoaded = "loaded";
export const nameOfInside = "inside";
export const nameOfTool = "screenFeedbackTool";
export const nameOfVersion = "screen-feedback-version-";
