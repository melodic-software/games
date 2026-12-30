import { aboutOf, pageOf } from "./about.ts";
import type { AgentSession } from "./contracts.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge, type Thread } from "./log.ts";
import { isUnfinished, type KnownComment, knownComments, type WaitingBatch } from "./query.ts";
import { wordsOf } from "./words.ts";

type Read = Pick<Awaited<ReturnType<AgentSession["read"]>>, "facts" | "numberedComments">;

/** What the commands say of the log. An agent knows a comment by its number. */
export function forAgent({ facts, numberedComments }: Read) {
  const state = merge(emptyState, facts);
  const known = knownComments({ state, unsent: [], numberedComments });
  // Why: an agent can name a comment that was not sent yet, and has to be told so.
  const idOf = (number: number): string | undefined => numberedComments[number - 1];
  const numberOf = (comment: string): number => numberedComments.indexOf(comment) + 1;

  const tellComment = (comment: Comment) => ({
    number: numberOf(comment.id),
    words: wordsOf(comment),
    about: aboutOf(comment),
    page: pageOf(comment),
    target: comment.target,
  });
  const tellShortly = ({ number, status, comment }: KnownComment) => ({
    number,
    status,
    words: wordsOf(comment),
    about: aboutOf(comment),
  });
  function tellItem(item: Comment | Reply) {
    if (item.motivation === "commenting") {
      return tellComment(item);
    }
    const about = known.get(item.target[0]);
    // Why: an agent that starts now has not read what the reply is about.
    return { ...(about && tellShortly(about)), reply: wordsOf(item) };
  }
  const tellMessage = ({ by, item }: Thread["messages"][number]) => ({
    by,
    words: wordsOf(item),
    at: item.created,
    ...(by === "agent" && { status: item["sf:status"] }),
  });

  return {
    comments: () => [...known.values()].map(tellShortly),
    comment(number: number) {
      const one = known.get(idOf(number) ?? "");
      return (
        one && {
          ...tellComment(one.comment),
          status: one.status,
          messages: one.thread?.messages.map(tellMessage),
        }
      );
    },
    batches: (batches: readonly WaitingBatch[]) =>
      batches.map(({ id, items }) => ({ id, comments: items.map(tellItem) })),
    unfinished: () => [...known.values()].filter(isUnfinished).map(tellShortly),
    commentsOf: (batch: string) => [...(state.batches.get(batch)?.comments ?? [])].map(numberOf),
    idOf,
    numberOf,
  };
}
