import { aboutOf, pageOf } from "./about.ts";
import type { AgentSession } from "./contracts.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge, type State, statusOf, type Thread } from "./log.ts";
import { numberIn, unfinishedThreads, type WaitingBatch } from "./query.ts";
import { wordsOf } from "./words.ts";

type Read = Pick<Awaited<ReturnType<AgentSession["read"]>>, "facts" | "numberedComments">;

/** What the commands say of the log. An agent knows a comment by its number. */
export function forAgent({ facts, numberedComments }: Read) {
  const state: State = merge(emptyState, facts);
  const numberOf = (comment: string): number => numberIn(numberedComments, comment);

  const tellComment = (comment: Comment) => ({
    number: numberOf(comment.id),
    words: wordsOf(comment),
    about: aboutOf(comment),
    page: pageOf(comment),
    target: comment.target,
  });
  const tellThread = (thread: Thread) => ({
    number: numberOf(thread.comment.id),
    status: statusOf(thread),
    words: wordsOf(thread.comment),
    about: aboutOf(thread.comment),
  });
  function tellItem(item: Comment | Reply) {
    if (item.motivation === "commenting") {
      return tellComment(item);
    }
    const [id] = item.target;
    const thread = state.threads.get(id);
    // Why: an agent that starts now has not read what the reply is about.
    return { ...(thread ? tellThread(thread) : { number: numberOf(id) }), reply: wordsOf(item) };
  }
  const tellMessage = ({ by, item }: Thread["messages"][number]) => ({
    by,
    words: wordsOf(item),
    at: item.created,
    ...(by === "agent" && { status: item["sf:status"] }),
  });

  return {
    comments: () => [...state.threads.values()].map(tellThread),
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
    unfinished: () => unfinishedThreads(state).map(tellThread),
    commentsOf: (batch: string) => [...(state.batches.get(batch)?.comments ?? [])].map(numberOf),
    numberOf,
  };
}
