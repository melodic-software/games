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
/** For a place that other windows write to as well. */
export interface Sharing {
  /** Nobody else writes meanwhile. The news is all that is stored, if others have written since the last turn. */
  turn<Result>(act: (news: Stored | undefined) => Promise<Result>): Promise<Result>;
  /** Another window has written something. */
  onNews(hear: () => void): void;
}
/** Where one session keeps its things. Each call settles when it is safe on the disk, and does all or nothing. */
export interface Storage {
  /** Left out where the session has the place for itself. */
  readonly sharing?: Sharing;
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

/** What only the running program knows of the agent. The rest follows from the facts. */
export interface Presence {
  readonly isListening: boolean;
  /** When an agent last did anything here. One has always been here: it opened the page. */
  readonly lastHeard: string;
  /** What the agent does now, when it belongs to no single comment. It ends when the agent says something else or begins to listen. */
  readonly step?: { readonly words: string; readonly at: string };
}
/** What the person is writing. */
export interface Writing {
  readonly item: Comment | Reply;
}
export interface SessionState extends Stored {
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
/** Where the marks of one document are now, by the ids of their targets. */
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
/** A mark of the comment in the editor, by the id of its target, after something on the page moved. */
export interface MovedMark extends Where {
  readonly target: string;
}
/** How a page in a frame looks, for the document around it. The person may see little else than the frame. */
export interface FrameStyle {
  readonly frame: FrameHere;
  readonly style: PageStyle;
}
/** The state of the session comes first. Each later push changes one part of it. */
export type Push =
  | { readonly type: "session-state"; readonly sessionState: SessionState }
  | { readonly type: "fact"; readonly fact: Fact }
  | { readonly type: "kept"; readonly item: Comment | Reply }
  | { readonly type: "dropped"; readonly id: string }
  | { readonly type: "numbered"; readonly numbered: NumberedComment }
  | { readonly type: "presence"; readonly presence: Presence }
  | { readonly type: "editor"; readonly writing?: Writing }
  | { readonly type: "places"; readonly places: Places }
  | { readonly type: "go-to"; readonly target: string }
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
  goTo(target: string): void;
  /** Sets something for this person on every page. Undefined puts it back. */
  set(name: string, value: unknown): Promise<void>;
  /** Also how something that was sent is changed or withdrawn: keep it, then send it. */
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
  /** It was here, which says nothing about its work. */
  opens(): void;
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
  /** What nobody has acknowledged, as far as this window knows without looking. */
  waiting(): readonly WaitingBatch[];
  acknowledge(batch: string): Promise<void>;
  /** Shows what the agent does now, until it says or does something else. It is not stored. */
  work(words: string): Promise<void>;
  /** All or none. */
  answer(answers: Some<NewAnswer>): Promise<void>;
}
