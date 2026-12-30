import { isWorthSending } from "./compose.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import type { State } from "./log.ts";
import type { Reason } from "./refused.ts";

/** Why an item cannot be sent together with these. Undefined: it can. */
export function whyNotSent(
  item: Comment | Reply,
  { threads }: Pick<State, "threads">,
  together: readonly (Comment | Reply)[],
): Reason | undefined {
  if (!isWorthSending(item)) {
    return "nothing-said";
  }
  const written = item.body.filter((one) => !("purpose" in one && one.purpose === "editing"));
  if (written.some((one) => "value" in one && one.value.length > limits.letters)) {
    return "too-long";
  }
  if (item.motivation === "commenting") {
    return undefined;
  }
  const [about] = item.target;
  const comment = together.find(({ id }) => id === about) ?? threads.get(about)?.comment;
  if (!comment) {
    return "comment-unknown";
  }
  const isLive = item["sf:status"] !== "withdrawn";
  return isLive && comment["sf:status"] === "withdrawn" ? "comment-withdrawn" : undefined;
}
/** A reply that has lost its comment, because that was withdrawn or cleared. It cannot be sent as it is. */
export const hasLostItsComment = (reason: Reason | undefined): boolean =>
  reason === "comment-unknown" || reason === "comment-withdrawn";
