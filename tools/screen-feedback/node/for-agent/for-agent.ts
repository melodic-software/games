import { aboutOf } from "../../core/about.ts";
import { claimOf } from "../../core/callout.ts";
import { isOrigin } from "../../core/compose.ts";
import type { AgentSession } from "../../core/contracts.ts";
import { detailsOf } from "../../core/details.ts";
import { attachmentsOf, type NoScreenshot, snapshotsOf } from "../../core/files.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { emptyState, merge, type Thread } from "../../core/log.ts";
import { namesOf } from "../../core/names.ts";
import {
  isUnfinished,
  type KnownComment,
  knownComments,
  type WaitingBatch,
} from "../../core/query.ts";
import { rewordingsOf } from "../../core/rewording.ts";
import { textOf } from "../../core/text.ts";
import { tellDetails } from "./tell-details.ts";

type Read = Pick<
  Awaited<ReturnType<AgentSession["read"]>>,
  "events" | "numberedComments" | "places"
>;

const aboutPlace = {
  unsure:
    "Its place is not sure. The page has changed, and another thing can stand there now. Ask the person which one is meant.",
  gone: "Its place is gone. What was marked is not on the page now.",
};

const late = "The page did not answer in time";
export const whyNoScreenshot: Readonly<Record<NoScreenshot, string>> = {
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
  { events, numberedComments, places }: Read,
  pathOf: (file: string) => string | undefined,
) {
  const state = merge(emptyState, events);
  const known = knownComments({ state, unsent: [], numberedComments });
  const names = namesOf(numberedComments);
  const ids = new Map([...names].map(([id, { key }]) => [key, id]));
  const claims = new Map(
    events.flatMap((event) =>
      event.type === "callouts-replaced"
        ? event.callouts.map((one) => [one.id, claimOf(one)] as const)
        : [],
    ),
  );
  const idOf = (key: string): string | undefined => ids.get(key);
  const keyOf = (comment: string): string => names.get(comment)?.key ?? comment;

  function tellName(comment: string) {
    const { key, number, page } = names.get(comment) ?? {};
    return { comment: key, number, page };
  }
  function tellFiles(item: Comment | Reply) {
    const files = attachmentsOf(item).map(({ id, format, label: name }) => ({
      name,
      format,
      path: pathOf(id),
    }));
    const { "sf:missingFiles": missingFiles } = item;
    return { ...(files.length > 0 && { files }), ...(missingFiles && { missingFiles }) };
  }
  function tellSnapshots(comment: Comment) {
    const screenshots = snapshotsOf(comment).map(
      ({
        sourceDate,
        "sf:marked": marked,
        "sf:unmarked": unmarked,
        "sf:noScreenshot": why,
        "sf:snapshot": snapshot,
      }) => ({
        ...(marked && { marked: pathOf(marked) }),
        ...(unmarked && { unmarked: pathOf(unmarked) }),
        ...(why && { noScreenshot: whyNoScreenshot[why] }),
        at: sourceDate,
        viewport: snapshot.viewport,
        ...(snapshot.frame && { frame: snapshot.frame }),
      }),
    );
    return screenshots.length > 0 && { screenshots, details: tellDetails(detailsOf(comment)) };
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
    text: textOf(comment),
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
    text: textOf(comment),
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
      reply: textOf(item),
      ...tellFiles(item),
      ...isWithdrawn,
    };
  }
  const tellMessage = ({ by, item }: Thread["messages"][number]) => ({
    by,
    text: textOf(item),
    ...(by === "user" && item.motivation === "replying" && tellFiles(item)),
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
