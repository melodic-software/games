import type { Item } from "./annotation.ts";
import type { Fact } from "./generated/feedback-log.ts";

export interface NumberedComment {
  readonly comment: string;
  readonly page: string;
}
export interface Stored {
  readonly facts: readonly Fact[];
  readonly unsent: readonly Item[];
  readonly numberedComments: readonly NumberedComment[];
}
