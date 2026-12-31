import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";

export interface NumberedComment {
  readonly comment: string;
  readonly page: string;
}
export interface Stored {
  readonly facts: readonly Fact[];
  readonly unsent: readonly (Comment | Reply)[];
  readonly numberedComments: readonly NumberedComment[];
}
