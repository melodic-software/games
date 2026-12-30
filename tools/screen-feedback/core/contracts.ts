import type { NewAnswer, Some } from "./annotation.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { WaitingBatch } from "./query.ts";

export interface Stored {
  readonly facts: readonly Fact[];
  /** Private to the person. */
  readonly unsent: readonly (Comment | Reply)[];
  /** Ids of comments. The first has number 1. None is ever taken out, so no number is used again. */
  readonly numbers: readonly string[];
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
}
export type Push =
  | { readonly type: "fact"; readonly fact: Fact }
  | { readonly type: "kept"; readonly item: Comment | Reply }
  | { readonly type: "dropped"; readonly id: string }
  | { readonly type: "numbered"; readonly comment: string }
  | { readonly type: "presence"; readonly presence: Presence };

/** What the person can do. Every window of the page has one and the same. */
export interface PersonSession {
  /** What is there now. Everything after it is pushed until the signal ends it. */
  open(hear: (push: Push) => void, signal: AbortSignal): Snapshot;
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
/** What the agent can do. One listens at a time: a new listener replaces the one before. No call gives it unsent words. */
export interface AgentSession {
  read(): Omit<Stored, "unsent"> & { readonly unsentCount: number };
  /** Waits for something that is not acknowledged. Changes nothing, so it may be stopped and begun again. */
  listen(signal: AbortSignal): Promise<Heard>;
  acknowledge(batch: string): Promise<void>;
  /** All or none. */
  answer(answers: Some<NewAnswer>): Promise<void>;
}
