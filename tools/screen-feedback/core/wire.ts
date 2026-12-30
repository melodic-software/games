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

/** The elements that show a document in a frame, the nearest first. */
export type FramesAround = Exclude<NonNullable<Target["scope"]>, string>;
export type FrameHere = FramesAround[number];

/** The box is where the document of the mark sees it. Whoever knows where that document is turns it into one of the page. */
export interface MadeHere extends Omit<FrameMark, "from" | "frame"> {
  readonly window: Size;
}
export interface MovedHere extends MovedMark {
  readonly windowWidth: number;
}
/** What a document of the page asks for. One that is late was there before the tool, so its scripts hear the keys first. */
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
/** A file on its way over HTTP. A server takes only so much at once. */
export interface FilePiece {
  readonly type: "file-piece";
  readonly id: string;
  readonly name: string;
  /** How many bytes came before it. */
  readonly from: number;
  /** Of the whole file. */
  readonly bytes: number;
  /** In Base64. */
  readonly content: string;
}
/** Each request gets an outcome, so a document knows whether anybody is there. */
export type FromDocument = Asked & { readonly request: string };

export interface Done {
  readonly isDone: true;
  /** In Base64. */
  readonly content?: string;
}
export type Outcome =
  | Done
  | {
      readonly isDone: false;
      readonly refused?: { readonly reason: Reason; readonly about: string };
    };
/** What a document is told. A frame also learns which frame it is. */
export type ToDocument =
  | { readonly type: "push"; readonly push: Push }
  | {
      readonly type: "outcome";
      readonly request: string;
      readonly outcome: Outcome;
    }
  | { readonly type: "frame"; readonly scope: FramesAround };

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
export interface DocumentSession
  extends Omit<PersonSession, "passMark" | "passMoved" | "keepFile" | "readFile"> {
  passMark(made: MadeHere): void;
  /** The person looks at this tab. The answer also says whether the program is still there. */
  used(): void;
  /** Asks only whether the program is still there. */
  check(): void;
  /** Settles when it was passed on, so that a page that scrolls does not send more than arrives. */
  passMoved(moved: MovedHere): Promise<void>;
  keepFile(id: string, file: UnstoredFile): Promise<void>;
  readFile(id: string): Promise<Blob | undefined>;
}
/** A file that is only in the page yet. A picture may still be drawn. */
export interface UnstoredFile {
  readonly name: string;
  readonly content: Blob | Promise<Blob>;
}

/** What a tool did not get rid of before it left. */
export interface LeftBehind {
  readonly unsaved: readonly (Comment | Reply)[];
  readonly writing?: Writing;
  readonly unstored: ReadonlyMap<string, UnstoredFile>;
}
/**
 * Stands in the world of the tool under one name that never changes. The page does not see that
 * world, but the program and the tool of a later session do.
 */
export interface ToolInPage {
  /** Takes it off the page. The next tool goes on with what is left. Nothing comes back from one that had not begun. */
  leave(): LeftBehind | undefined;
  describeFrame(element: Element): FrameHere;
  /**
   * False: the window has got another document since. A script that touches a frame before its page
   * has come makes that happen, and the browser takes away every listener.
   */
  isHere(): boolean;
  /** A file on its way to the program, which reads it by itself. */
  contentOf(id: string): Blob | undefined;
  /** For a picture: takes secrets out of sight, and the tool, whose marks can stay. True: it is painted. */
  hide(withMarks: boolean): Promise<boolean>;
  /** False: all came back before, because the picture took too long. */
  show(): boolean;
}
export const nameOfTool = "screenFeedbackTool";
/** With its number behind it, the address that a version has in the browser and in what it throws. */
export const nameOfVersion = "screen-feedback-version-";
