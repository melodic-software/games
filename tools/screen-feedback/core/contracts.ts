import type { NewAnswer, Some } from "./annotation.ts";
import type { Gesture, Mark } from "./compose.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { PageStyle } from "./page-colors.ts";
import type { WaitingBatch } from "./query.ts";
import type { Settings } from "./settings.ts";
import type { FrameHere } from "./wire.ts";

export interface Stored {
  readonly facts: readonly Fact[];
  readonly unsent: readonly (Comment | Reply)[];
  readonly numberedComments: readonly string[];
}
export interface Storage {
  load(): Promise<Stored>;
  append(facts: Some<Fact>): Promise<void>;
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  giveNumber(comment: string): Promise<void>;
}

export type Presence =
  { readonly isListening: true } | { readonly isListening: false; readonly lastHeard?: string };
export interface Writing {
  readonly item: Comment | Reply;
  readonly isOneClick: boolean;
}
export interface SessionState extends Stored {
  readonly presence: Presence;
  readonly isEditorOpen: boolean;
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
export interface FrameMark {
  readonly mark: Mark;
  readonly gesture: Gesture;
  readonly box: Box;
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
  | { readonly type: "numbered"; readonly comment: string }
  | { readonly type: "presence"; readonly presence: Presence }
  | { readonly type: "editor"; readonly isOpen: boolean }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "mark"; readonly made: FrameMark }
  | { readonly type: "settings"; readonly settings: Settings }
  | { readonly type: "style"; readonly shown: FrameStyle };

export interface PersonSession {
  open(hear: (push: Push) => void, signal: AbortSignal): void;
  setWriting(writing: Writing | undefined): void;
  useTool(tool: string | undefined): void;
  passMark(made: FrameMark): void;
  passStyle(shown: FrameStyle): void;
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
  read(): Promise<
    Omit<Stored, "unsent"> & {
      readonly unsentCount: number;
      readonly isEditorOpen: boolean;
    }
  >;
  listen(signal: AbortSignal): Promise<Heard>;
  acknowledge(batch: string): Promise<void>;
  answer(answers: Some<NewAnswer>): Promise<void>;
}
