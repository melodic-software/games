import { aboutOf } from "./about.ts";
import type { AgentSession } from "./contracts.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge, type State, statusOf, type Thread } from "./log.ts";
import { unfinishedThreads, type WaitingBatch } from "./query.ts";
import { wordsOf } from "./words.ts";

type Read = Pick<Awaited<ReturnType<AgentSession["read"]>>, "facts" | "numberedComments">;

/** What the commands say of the log. An agent knows a comment by its number. */
export function forAgent({ facts, numberedComments }: Read) {
  const state: State = merge(emptyState, facts);
  const numberOf = (comment: string): number => numberedComments.indexOf(comment) + 1;

  const tellComment = (comment: Comment) => ({
    number: numberOf(comment.id),
    words: wordsOf(comment),
    about: aboutOf(comment),
    page: comment.target[0].scope ?? comment.target[0].source,
    target: comment.target,
  });
  const tellItem = (item: Comment | Reply) =>
    item.motivation === "commenting"
      ? tellComment(item)
      : { number: numberOf(item.target[0]), reply: wordsOf(item) };
  const tellMessage = ({ by, item }: Thread["messages"][number]) => ({
    by,
    words: wordsOf(item),
    at: item.created,
    ...(by === "agent" && { status: item["sf:status"] }),
  });

  return {
    comments: () =>
      [...state.threads.values()].map((thread) => ({
        number: numberOf(thread.comment.id),
        status: statusOf(thread),
        words: wordsOf(thread.comment),
      })),
    comment(number: number) {
      const thread = state.threads.get(numberedComments[number - 1] ?? "");
      return (
        thread && {
          ...tellComment(thread.comment),
          status: statusOf(thread),
          messages: thread.messages.map(tellMessage),
        }
      );
    },
    batches: (batches: readonly WaitingBatch[]) =>
      batches.map(({ id, items }) => ({ id, comments: items.map(tellItem) })),
    unfinished: () => unfinishedThreads(state).map(({ comment }) => numberOf(comment.id)),
    commentsOf: (batch: string) => [...(state.batches.get(batch)?.comments ?? [])].map(numberOf),
    numberOf,
  };
}
