import type { NewAnswer, Some } from "./annotation.ts";
import type { Gesture, Mark } from "./compose.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { PageStyle } from "./page-colors.ts";
import type { WaitingBatch } from "./query.ts";
import type { Settings } from "./settings.ts";
import type { Size } from "./shapes.ts";
import type { FrameHere } from "./wire.ts";

export interface NumberedComment {
  readonly comment: string;
  readonly page: string;
}
export interface Stored {
  readonly facts: readonly Fact[];
  readonly unsent: readonly (Comment | Reply)[];
  readonly numberedComments: readonly NumberedComment[];
}
export interface Sharing {
  turn<Result>(act: (news: Stored | undefined) => Promise<Result>): Promise<Result>;
  onNews(hear: () => void): void;
}
export interface Storage {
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

export interface Presence {
  readonly isListening: boolean;
  readonly lastHeard: string;
  readonly step?: { readonly words: string; readonly at: string };
}
export interface Writing {
  readonly item: Comment | Reply;
}
export interface SessionState extends Stored {
  readonly presence: Presence;
  readonly writing?: Writing;
  readonly tool?: string;
  readonly settings: Settings;
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export type PlaceState = "shown" | "hidden" | "unsure" | "gone";
export type Places = Readonly<Record<string, PlaceState>>;
export interface Where {
  readonly box: Box;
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
export interface MovedMark extends Where {
  readonly target: string;
}
export interface FrameStyle {
  readonly frame: FrameHere;
  readonly style: PageStyle;
}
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

export interface PersonSession {
  open(hear: (push: Push) => void, signal: AbortSignal): void;
  setWriting(writing: Writing | undefined): void;
  useTool(tool: string | undefined): void;
  passMark(made: FrameMark): void;
  passMoved(moved: MovedMark): void;
  passFrameMoved(): void;
  passStyle(shown: FrameStyle): void;
  passPlaces(places: Places): void;
  goTo(target: string): void;
  set(name: string, value: unknown): Promise<void>;
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  /** Settles when it is safe on the disk. An item that names it is kept after that. */
  keepFile(file: FileToKeep): Promise<void>;
  /** For a small picture of it. */
  readFile(id: string): Promise<Uint8Array | undefined>;
  send(ids: readonly string[]): Promise<void>;
}

export type Heard =
  | { readonly type: "batches"; readonly batches: Some<WaitingBatch> }
  | { readonly type: "replaced" }
  | { readonly type: "stopped" };
export interface AgentSession {
  opens(): void;
  read(): Promise<
    Omit<Stored, "unsent"> & {
      readonly unsentCount: number;
      readonly isEditorOpen: boolean;
      readonly places: Places;
    }
  >;
  listen(signal: AbortSignal): Promise<Heard>;
  waiting(): readonly WaitingBatch[];
  acknowledge(batch: string): Promise<void>;
  work(words: string): Promise<void>;
  answer(answers: Some<NewAnswer>): Promise<void>;
}
