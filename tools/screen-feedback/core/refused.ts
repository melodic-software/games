export type Reason =
  | "nothing-said"
  | "no-words"
  | "too-long"
  | "file-unreadable"
  | "no-picture"
  | "comment-unknown"
  | "comment-withdrawn"
  | "batch-unknown"
  | "batch-not-acknowledged";

export class Refused extends Error {
  readonly reason: Reason;
  readonly about: string;

  constructor(reason: Reason, about: string) {
    super(`${reason}: ${about}`);
    this.reason = reason;
    this.about = about;
  }
}
