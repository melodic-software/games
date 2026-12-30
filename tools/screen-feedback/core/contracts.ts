import type { NewAnswer, Some } from "./annotation.ts";
import type { Gesture, Mark } from "./compose.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { PageStyle } from "./page-colors.ts";
import type { WaitingBatch } from "./query.ts";
import type { Settings } from "./settings.ts";
import type { Size } from "./shapes.ts";
import type { FrameHere } from "./wire.ts";

/** The comments of all pages in one row. None is ever taken out, so no number is used again. */
export interface NumberedComment {
  readonly comment: string;
  readonly page: string;
}
export interface Stored {
  readonly facts: readonly Fact[];
  /** Private to the person. */
  readonly unsent: readonly (Comment | Reply)[];
  readonly numberedComments: readonly NumberedComment[];
}
/** Where one session keeps its things. Each call settles when it is safe on the disk, and does all or nothing. */
export interface Storage {
  load(): Promise<Stored>;
  append(facts: Some<Fact>): Promise<void>;
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  giveNumber(given: NumberedComment): Promise<void>;
  keepFile(file: FileToKeep): Promise<void>;
  /** Undefined: it is not there, or larger than that. */
  readFile(id: string, mostBytes: number): Promise<Uint8Array | undefined>;
  /** Drops the files that nothing names, except new ones, which a page may still hold. */
  keepOnlyFiles(named: ReadonlySet<string>): Promise<void>;
}
export interface FileToKeep {
  readonly id: string;
  readonly name: string;
  readonly content: AsyncIterable<Uint8Array>;
}

export type Presence =
  { readonly isListening: true } | { readonly isListening: false; readonly lastHeard?: string };
/** What the person is writing. */
export interface Writing {
  readonly item: Comment | Reply;
}
export interface Snapshot extends Stored {
  readonly presence: Presence;
  /** What is in the editor of this tab, with the words that it had when its marks last changed. */
  readonly writing?: Writing;
  /** The tool that is active in every document of the tab. */
  readonly tool?: string;
  readonly settings: Settings;
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/**
 * Hidden: covered, clipped, outside of the window, or a film is at another time. Unsure: something
 * stands there, but nothing says that it is still what was marked.
 */
export type PlaceState = "shown" | "hidden" | "unsure" | "gone";
/** Where the marks of one document are now, by the ids of their spots. */
export type Places = Readonly<Record<string, PlaceState>>;
/** Where a mark is in the outermost document. */
export interface Where {
  readonly box: Box;
  /** All that an arrow takes. The box is where it points. */
  readonly arrow?: Box;
}
export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}
/** A mark made in a frame. */
export interface FrameMark extends Where {
  readonly mark: Mark;
  readonly gesture: Gesture;
  /** How it is drawn, in pixels of its own document. */
  readonly path: string;
  /** Where its document begins in the outermost one, and how large a pixel of it is there. */
  readonly from: Placed;
  /** Its document, when that is a frame. */
  readonly frame?: Size;
}
/** A mark of the comment in the editor, by the id of its spot, after something on the page moved. */
export interface MovedMark extends Where {
  readonly spot: string;
}
/** How a page in a frame looks, for the document around it. The person may see little else than the frame. */
export interface FrameStyle {
  readonly frame: FrameHere;
  readonly style: PageStyle;
}
/** A snapshot comes first. Each later push changes one part of it. */
export type Push =
  | { readonly type: "snapshot"; readonly snapshot: Snapshot }
  | { readonly type: "fact"; readonly fact: Fact }
  | { readonly type: "kept"; readonly item: Comment | Reply }
  | { readonly type: "dropped"; readonly id: string }
  | { readonly type: "numbered"; readonly numbered: NumberedComment }
  | { readonly type: "presence"; readonly presence: Presence }
  | { readonly type: "editor"; readonly writing?: Writing }
  | { readonly type: "places"; readonly places: Places }
  | { readonly type: "go-to"; readonly spot: string }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "mark"; readonly made: FrameMark }
  | { readonly type: "moved"; readonly moved: MovedMark }
  | { readonly type: "frame-moved" }
  | { readonly type: "settings"; readonly settings: Settings }
  | { readonly type: "style"; readonly shown: FrameStyle };

/** What the person can do in one tab. All documents in the tab have one and the same. */
export interface PersonSession {
  /** Tells what is there now and everything after it, until the signal ends it. */
  open(hear: (push: Push) => void, signal: AbortSignal): void;
  /** Undefined: the editor is closed. The tab remembers it, so the next document can go on with it. */
  setWriting(writing: Writing | undefined): void;
  /** Starts the tool in every document of the tab, or ends it. */
  useTool(tool: string | undefined): void;
  /** From a frame to the document with the editor. */
  passMark(made: FrameMark): void;
  passMoved(moved: MovedMark): void;
  /** From the document around a frame. The one in the frame cannot see that it moved, and says again where its marks are. */
  passFrameMoved(): void;
  /** From a frame to the document with the panel. */
  passStyle(shown: FrameStyle): void;
  /** From each document to the one with the panel. */
  passPlaces(places: Places): void;
  /** From the panel to the document that has the mark. */
  goTo(spot: string): void;
  /** Sets something for this person on every page. Undefined puts it back. */
  set(name: string, value: unknown): Promise<void>;
  /** Also how something that was sent is changed or taken back: keep it, then send it. */
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  /** Settles when it is safe on the disk. An item that names it is kept after that. */
  keepFile(file: FileToKeep): Promise<void>;
  /** For a small picture of it. */
  readFile(id: string): Promise<Uint8Array | undefined>;
  /** What another window has sent or dropped meanwhile is left out. */
  send(ids: readonly string[]): Promise<void>;
}

export type Heard =
  | { readonly type: "batches"; readonly batches: Some<WaitingBatch> }
  | { readonly type: "replaced" }
  | { readonly type: "stopped" };
/** What the agent can do. One listens at a time: a new listener replaces the one before. No call gives it unsent words. */
export interface AgentSession {
  read(): Promise<
    Omit<Stored, "unsent"> & {
      readonly unsentCount: number;
      readonly isEditorOpen: boolean;
      /** As far as the pages that are open now can say. */
      readonly places: Places;
    }
  >;
  /** Waits for something that is not acknowledged. Changes nothing, so it may be stopped and begun again. */
  listen(signal: AbortSignal): Promise<Heard>;
  acknowledge(batch: string): Promise<void>;
  /** All or none. */
  answer(answers: Some<NewAnswer>): Promise<void>;
}
