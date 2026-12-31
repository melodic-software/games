import { aboutOf } from "./about.ts";
import { claimOf } from "./callout.ts";
import { isOrigin } from "./compose.ts";
import type { AgentSession } from "./contracts.ts";
import { detailsOf } from "./details.ts";
import { attachmentsOf, type NoPicture, snapshotsOf } from "./files.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, merge, type Thread } from "./log.ts";
import { namesOf } from "./names.ts";
import { isUnfinished, type KnownComment, knownComments, type WaitingBatch } from "./query.ts";
import { rewordingsOf } from "./rewording.ts";
import { tellDetails } from "./tell-details.ts";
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

const late = "The page did not answer in time";
export const whyNoPicture: Readonly<Record<NoPicture, string>> = {
  private: "Something private, or a frame, could not be hidden for sure.",
  failed: "The browser could not take or draw it.",
  unfinished: "The page closed or was reloaded before it was stored.",
  "late-waiting": `${late} while the tool waited for an earlier picture.`,
  "late-finding": `${late} while the tool looked for closed shadow roots.`,
  "late-hiding": `${late} while the tool hid what is private.`,
  "late-capturing": `${late} while the browser took the picture.`,
  "late-showing": `${late} while the tool showed the page again.`,
};

export function forAgent(
  { facts, numberedComments, places }: Read,
  pathOf: (file: string) => string | undefined,
) {
  const state = merge(emptyState, facts);
  const known = knownComments({ state, unsent: [], numberedComments });
  const names = namesOf(numberedComments);
  const ids = new Map([...names].map(([id, { key }]) => [key, id]));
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
  function tellFiles(item: Comment | Reply) {
    const files = attachmentsOf(item).map(({ id, format, "sf:name": name }) => ({
      name,
      format,
      path: pathOf(id),
    }));
    const { "sf:missing": missingFiles } = item;
    return { ...(files.length > 0 && { files }), ...(missingFiles && { missingFiles }) };
  }
  function tellSnapshots(comment: Comment) {
    const pictures = snapshotsOf(comment).map(
      ({
        sourceDate,
        "sf:marked": marked,
        "sf:unmarked": unmarked,
        "sf:noPicture": why,
        "sf:snapshot": snapshot,
      }) => ({
        ...(marked && { marked: pathOf(marked) }),
        ...(unmarked && { unmarked: pathOf(unmarked) }),
        ...(why && { missing: whyNoPicture[why] }),
        at: sourceDate,
        window: snapshot.window,
        ...(snapshot.frame && { frame: snapshot.frame }),
      }),
    );
    return pictures.length > 0 && { pictures, details: tellDetails(detailsOf(comment)) };
  }
  function tellRewordings(item: Comment | Reply) {
    const rewordings = rewordingsOf(item).map(({ from, to }) => ({ from, to }));
    return rewordings.length > 0 && { rewordings };
  }
  function tellPlace({ target }: Comment) {
    const states = target.map(({ id }) => places[id]);
    const worst = (["unsure", "gone"] as const).find((one) => states.includes(one));
    return worst && { place: aboutPlace[worst] };
  }
  const tellComment = (comment: Comment) => ({
    ...tellName(comment.id),
    words: wordsOf(comment),
    ...tellRewordings(comment),
    about: aboutOf(comment, claims),
    ...tellPlace(comment),
    ...tellFiles(comment),
    ...tellSnapshots(comment),
    target: comment.target.map(({ state: _told, ...target }) => target),
    ...(comment.body.some(isOrigin) && { arrowsFrom: comment.body.filter(isOrigin) }),
  });
  const tellShortly = ({ status, comment }: KnownComment) => ({
    ...tellName(comment.id),
    status,
    words: wordsOf(comment),
    ...tellRewordings(comment),
    about: aboutOf(comment, claims),
    ...tellPlace(comment),
  });
  function tellItem(item: Comment | Reply) {
    const isWithdrawn = item["sf:status"] === "withdrawn" && { withdrawn: true };
    if (item.motivation === "commenting") {
      return { ...tellComment(item), ...isWithdrawn };
    }
    const about = known.get(item.target[0]);
    return {
      ...(about && tellShortly(about)),
      reply: wordsOf(item),
      ...tellFiles(item),
      ...isWithdrawn,
    };
  }
  const tellMessage = ({ by, item }: Thread["messages"][number]) => ({
    by,
    words: wordsOf(item),
    ...(by === "person" && item.motivation === "replying" && tellFiles(item)),
    at: item.created,
    ...(item["sf:status"] && { status: item["sf:status"] }),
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
