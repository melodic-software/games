export type Reason =
  | "nothing-said"
  | "no-words"
  | "too-long"
  | "comment-unknown"
  | "comment-withdrawn"
  | "batch-unknown"
  | "batch-not-acknowledged"
  | "not-sent-yet"
  | "changed-elsewhere";

/** Nothing was stored. The reason is a code, because the window and the command say it in different words. */
export class Refused extends Error {
  readonly reason: Reason;
  /** Id of the comment, reply or batch that stands in the way. */
  readonly about: string;
  /** The others that do, when they can be named at once. */
  readonly others: readonly string[];

  constructor(reason: Reason, about: string, others: readonly string[] = []) {
    super(`${reason}: ${about}`);
    this.reason = reason;
    this.about = about;
    this.others = others;
  }
}
