import { type Item, isResponse } from "./annotation.ts";
import { isWorthSending } from "./compose.ts";
import type { Comment, Reply, Response } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { isAboutRequest, type State } from "./log.ts";
import type { Reason } from "./refused.ts";
import { textsIn } from "./response.ts";
import { isSuggestedEdit } from "./suggested-edit.ts";

const writtenIn = ({ body }: Comment | Reply): string[] =>
  body
    .filter((one) => !("purpose" in one && one.purpose === "editing") || isSuggestedEdit(one))
    .flatMap((one) => ("value" in one ? [one.value] : []));

export function whyNotSent(
  item: Item,
  { threads }: Pick<State, "threads">,
  together: readonly Item[],
): Reason | undefined {
  if (!isWorthSending(item)) {
    return "nothing-said";
  }
  const written = isResponse(item) ? textsIn(item) : writtenIn(item);
  if (written.some((text) => text.length > limits.letters)) {
    return "too-long";
  }
  return item.motivation === "commenting" ? undefined : whyNoThread(item, threads, together);
}
const isLive = (item: Item): boolean => item["sf:status"] !== "withdrawn";
function whyNoThread(
  item: Reply | Response,
  threads: State["threads"],
  together: readonly Item[],
): Reason | undefined {
  const [about] = item.target;
  const thread = threads.get(about);
  if (thread && isAboutRequest(thread)) {
    return thread.isWithdrawn && !isResponse(item) && isLive(item)
      ? "request-withdrawn"
      : undefined;
  }
  const comment = isResponse(item)
    ? undefined
    : (together.find(({ id }) => id === about) ?? thread?.comment);
  if (!comment) {
    return "comment-unknown";
  }
  return isLive(item) && comment["sf:status"] === "withdrawn" ? "comment-withdrawn" : undefined;
}
export const hasLostItsThread = (reason: Reason | undefined): boolean =>
  reason === "comment-unknown" || reason === "comment-withdrawn" || reason === "request-withdrawn";
