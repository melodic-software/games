import { withoutStep } from "../../core/compose.ts";
import { withSameLeftOut } from "../../core/details.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";

type Item = Comment | Reply | undefined;
export interface Step {
  readonly item: Comment | Reply;
  readonly before: Item;
  readonly after: Comment | undefined;
  readonly sentThen: string | undefined;
  readonly wasClosed: boolean;
  readonly isDeletion: boolean;
}
export type Turn = readonly [from: Item, to: Item];

const isReply = (item: Item): item is Reply => item?.motivation === "replying";

export const undoOf = ({ before, after }: Step): Turn => [after, before];
export const redoOf = ({ before, after }: Step): Turn => [before, after];

/** What a step leaves of a comment that changed since. A reply has no marks to take back. */
export const turned = (now: Item, [from, to]: Turn): Comment | undefined =>
  now?.motivation !== "commenting" || isReply(from) || isReply(to)
    ? undefined
    : withSameLeftOut(withoutStep(now, { before: to, after: from }), now);
