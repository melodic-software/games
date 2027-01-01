import type { Comment, LogEvent, Reply } from "./generated/feedback-log.ts";

export interface NumberedComment {
  readonly comment: string;
  readonly page: string;
}
export type Seen = Readonly<Record<string, string>>;
export interface Stored {
  readonly events: readonly LogEvent[];
  readonly unsent: readonly (Comment | Reply)[];
  readonly numberedComments: readonly NumberedComment[];
  readonly seen: Seen;
}
