import type { Item } from "./annotation.ts";
import type { LogEvent } from "./generated/feedback-log.ts";

export interface NumberedComment {
  readonly comment: string;
  readonly page: string;
}
export interface Stored {
  readonly events: readonly LogEvent[];
  readonly unsent: readonly Item[];
  readonly numberedComments: readonly NumberedComment[];
}
