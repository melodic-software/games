export type Reason =
  | "nothing-said"
  | "no-words"
  | "too-long"
  | "file-unreadable"
  | "no-picture"
  | "comment-unknown"
  | "comment-withdrawn"
  | "request-withdrawn"
  | "batch-unknown"
  | "batch-not-acknowledged"
  | "not-sent-yet"
  | "changed-elsewhere"
  | "not-set";

export class Refused extends Error {
  readonly reason: Reason;
  readonly about: string;
  readonly others: readonly string[];

  constructor(reason: Reason, about: string, others: readonly string[] = []) {
    super(`${reason}: ${about}`);
    this.reason = reason;
    this.about = about;
    this.others = others;
  }
}
