import type { NewAnswer, Some } from "./annotation.ts";
import type { NewCallout } from "./callout.ts";
import type { Gesture, Mark } from "./compose.ts";
import type { Callout, Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { PageStyle } from "./page-colors.ts";
import type { WaitingBatch } from "./query.ts";
import type { Settings } from "./settings.ts";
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
export interface Storage {
  load(): Promise<Stored>;
  append(facts: Some<Fact>): Promise<void>;
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  giveNumber(given: NumberedComment): Promise<void>;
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
export interface FrameMark extends Where {
  readonly mark: Mark;
  readonly gesture: Gesture;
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
  acknowledge(batch: string): Promise<void>;
  work(words: string): Promise<void>;
  answer(answers: Some<NewAnswer>): Promise<void>;
  /** Takes the place of all callouts of the page. All or none. */
  explain(page: string, callouts: readonly NewCallout[]): Promise<readonly Callout[]>;
}
