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

/** Nothing was stored. The reason is a code, because the window and the command say it in different words. */
export class Refused extends Error {
  readonly reason: Reason;
  /** Id of the comment, reply or batch that stands in the way. */
  readonly about: string;

  constructor(reason: Reason, about: string) {
    super(`${reason}: ${about}`);
    this.reason = reason;
    this.about = about;
  }
}
