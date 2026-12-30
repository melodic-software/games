import type { NewAnswer, Some } from "./annotation.ts";
import type { Gesture, Mark } from "./compose.ts";
import type { Action, Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { WaitingBatch } from "./query.ts";

export interface Stored {
  readonly facts: readonly Fact[];
  /** Private to the person. */
  readonly unsent: readonly (Comment | Reply)[];
  /** Ids. The first comment has number 1. None is ever taken out, so no number is used again. */
  readonly numberedComments: readonly string[];
}
/** Where one session keeps its things. Each call settles when it is safe on the disk, and does all or nothing. */
export interface Storage {
  load(): Promise<Stored>;
  append(facts: Some<Fact>): Promise<void>;
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  giveNumber(comment: string): Promise<void>;
}

export type Presence =
  { readonly isListening: true } | { readonly isListening: false; readonly lastHeard?: string };
export interface Snapshot extends Stored {
  readonly presence: Presence;
  readonly isEditorOpen: boolean;
  /** The tool that is active in every document of the tab. */
  readonly tool?: string;
  /** What the person did last in this tab, in all its documents. The oldest comes first. */
  readonly actions: readonly Action[];
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** A mark made in a frame. The box says where it is in the outermost document. */
export interface FrameMark {
  readonly mark: Mark;
  readonly gesture: Gesture;
  readonly box: Box;
}
/** A snapshot comes first. Each later push changes one part of it. */
export type Push =
  | { readonly type: "snapshot"; readonly snapshot: Snapshot }
  | { readonly type: "fact"; readonly fact: Fact }
  | { readonly type: "kept"; readonly item: Comment | Reply }
  | { readonly type: "dropped"; readonly id: string }
  | { readonly type: "numbered"; readonly comment: string }
  | { readonly type: "presence"; readonly presence: Presence }
  | { readonly type: "editor"; readonly isOpen: boolean }
  | { readonly type: "tool"; readonly tool?: string }
  | { readonly type: "actions"; readonly actions: readonly Action[] }
  | { readonly type: "mark"; readonly made: FrameMark };

/** What the person can do in one tab. All documents in the tab have one and the same. */
export interface PersonSession {
  /** Tells what is there now and everything after it, until the signal ends it. */
  open(hear: (push: Push) => void, signal: AbortSignal): void;
  /** The editor closes with the signal, so with its document at the latest. */
  openEditor(signal: AbortSignal): void;
  /** Starts the tool in every document of the tab, or ends it. */
  useTool(tool: string | undefined): void;
  /** From a frame to the document with the editor. */
  passMark(made: FrameMark): void;
  /** Keeps what the person did on the page beyond a reload. */
  note(actions: Some<Action>): void;
  /** Also how something that was sent is changed or taken back: keep it, then send it. */
  keep(item: Comment | Reply): Promise<void>;
  drop(id: string): Promise<void>;
  /** What another window has sent or dropped meanwhile is left out. */
  send(ids: readonly string[]): Promise<void>;
}

export type Heard =
  | { readonly type: "batches"; readonly batches: Some<WaitingBatch> }
  | { readonly type: "replaced" }
  | { readonly type: "stopped" };
/** What the agent can do. One listens at a time: a new listener replaces the one before. No call gives it unsent words or actions. */
export interface AgentSession {
  read(): Promise<
    Omit<Stored, "unsent"> & {
      readonly unsentCount: number;
      readonly isEditorOpen: boolean;
    }
  >;
  /** Waits for something that is not acknowledged. Changes nothing, so it may be stopped and begun again. */
  listen(signal: AbortSignal): Promise<Heard>;
  acknowledge(batch: string): Promise<void>;
  /** All or none. */
  answer(answers: Some<NewAnswer>): Promise<void>;
}
