import { aboutOf } from "./about.ts";
import { claimOf } from "./callout.ts";
import { isOrigin } from "./compose.ts";
import type { AgentSession } from "./contracts.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge, type Thread } from "./log.ts";
import { namesOf } from "./names.ts";
import { isUnfinished, type KnownComment, knownComments, type WaitingBatch } from "./query.ts";
import { wordsOf } from "./words.ts";

type Read = Pick<
  Awaited<ReturnType<AgentSession["read"]>>,
  "facts" | "numberedComments" | "places"
>;

const aboutPlace = {
  unsure:
    "Its place is not sure. The page has changed, and another thing can stand there now. Ask the person which one is meant.",
  gone: "Its place is gone. What was marked is not on the page now.",
};

/**
 * What the commands say of the log. An agent calls a comment by its key. The number and the page
 * are what the person sees and says.
 */
export function forAgent({ facts, numberedComments, places }: Read) {
  const state = merge(emptyState, facts);
  const known = knownComments({ state, unsent: [], numberedComments });
  // Why: an agent can name a comment that was not sent yet, and has to be told so.
  const names = namesOf(numberedComments);
  const ids = new Map([...names].map(([id, { key }]) => [key, id]));
  // Why: a mark names the callouts under it by their ids, and others can have taken their place since.
  const claims = new Map(
    facts.flatMap((fact) =>
      fact.type === "explained" ? fact.callouts.map((one) => [one.id, claimOf(one)] as const) : [],
    ),
  );
  const idOf = (key: string): string | undefined => ids.get(key);
  const keyOf = (comment: string): string => names.get(comment)?.key ?? comment;

  function tellName(comment: string) {
    const { key, number, page } = names.get(comment) ?? {};
    return { comment: key, number, page };
  }
  function tellPlace({ target }: Comment) {
    const states = target.map(({ id }) => places[id]);
    const worst = (["unsure", "gone"] as const).find((one) => states.includes(one));
    return worst && { place: aboutPlace[worst] };
  }
  const tellComment = (comment: Comment) => ({
    ...tellName(comment.id),
    words: wordsOf(comment),
    about: aboutOf(comment, claims),
    ...tellPlace(comment),
    target: comment.target,
    ...(comment.body.some(isOrigin) && { arrowsFrom: comment.body.filter(isOrigin) }),
  });
  const tellShortly = ({ status, comment }: KnownComment) => ({
    ...tellName(comment.id),
    status,
    words: wordsOf(comment),
    about: aboutOf(comment, claims),
    ...tellPlace(comment),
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
    comment(key: string) {
      const one = known.get(idOf(key) ?? "");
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
    commentsOf: (batch: string) => [...(state.batches.get(batch)?.comments ?? [])].map(keyOf),
    idOf,
    keyOf,
  };
}
