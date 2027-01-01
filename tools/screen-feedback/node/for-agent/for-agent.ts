import { aboutOf } from "../../core/about.ts";
import { hasBody, type Item, isResponse } from "../../core/annotation.ts";
import { claimOf } from "../../core/callout.ts";
import { kindOf } from "../../core/comment-kind.ts";
import { isOrigin } from "../../core/compose.ts";
import type { AgentSession } from "../../core/contracts.ts";
import { detailsOf } from "../../core/details.ts";
import { attachmentsOf, type NoScreenshot, snapshotsOf } from "../../core/files.ts";
import type { Comment, Reply, Response } from "../../core/generated/feedback-log.ts";
import {
  emptyState,
  isAboutRequest,
  merge,
  type RequestThread,
  statusOf,
  type Thread,
  threadIdOf,
} from "../../core/log.ts";
import { namesOf } from "../../core/names.ts";
import {
  isUnfinished,
  type KnownComment,
  knownComments,
  type WaitingBatch,
} from "../../core/query.ts";
import { type RequestNow, requestsNow, requestsOldestFirst } from "../../core/request-now.ts";
import type { AnswerToRequest } from "../../core/response.ts";
import { suggestedEditsOf } from "../../core/suggested-edit.ts";
import { textOf } from "../../core/text.ts";
import { valueChangesOf } from "../../core/value-changes.ts";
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
  agent?: string,
) {
  const state = merge(emptyState, events);
  const known = knownComments({ state, drafts: [], numberedComments });
  const names = namesOf(numberedComments);
  const isOwn = ({ request }: Pick<RequestThread, "request">): boolean =>
    request.creator.name === agent;
  const requests = new Map(
    requestsOldestFirst(state)
      .toSorted((one, other) => Number(isOwn(one)) - Number(isOwn(other)))
      .map(({ request }) => [request.id, request["sf:request"].id]),
  );
  const keys = new Map([...[...names].map(([id, { key }]) => [id, key] as const), ...requests]);
  const ids = new Map([...keys].map(([id, key]) => [key, id]));
  const claims = new Map(
    events.flatMap((event) =>
      event.type === "callouts-replaced"
        ? event.callouts.map((one) => [one.id, claimOf(one)] as const)
        : [],
    ),
  );
  const idOf = (key: string): string | undefined => ids.get(key);
  const keyOf = (comment: string): string => keys.get(comment) ?? comment;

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
        ...(snapshot.title !== undefined && { title: snapshot.title }),
        ...(snapshot.scroll && { scroll: snapshot.scroll }),
        ...(snapshot.frame && { frame: snapshot.frame }),
      }),
    );
    return screenshots.length > 0 && { screenshots, details: tellDetails(detailsOf(comment)) };
  }
  function tellSuggestedEdits(item: Comment | Reply) {
    const suggestedEdits = suggestedEditsOf(item).map(({ from, to }) => ({ from, to }));
    return suggestedEdits.length > 0 && { suggestedEdits };
  }
  function tellValues(item: Comment | Reply) {
    const values = valueChangesOf(item);
    return values.length > 0 && { values };
  }
  function tellPlace({ target }: Comment) {
    const states = target.map(({ id }) => places[id]);
    const worst = (["unsure", "gone"] as const).find((one) => states.includes(one));
    return worst && { place: aboutPlace[worst] };
  }
  function tellKind(comment: Comment) {
    const kind = kindOf(comment);
    return kind !== undefined && { kind };
  }
  const tellComment = (comment: Comment) => ({
    ...tellName(comment.id),
    ...tellKind(comment),
    text: textOf(comment),
    ...tellSuggestedEdits(comment),
    ...tellValues(comment),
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
    ...tellKind(comment),
    text: textOf(comment),
    ...tellSuggestedEdits(comment),
    ...tellValues(comment),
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
  const isToRequest = (item: Item): item is Reply | Response => requests.has(threadIdOf(item));
  const tellAnswer = (answer: AnswerToRequest) =>
    "comments" in answer && answer.comments
      ? { ...answer, comments: answer.comments.map(keyOf) }
      : answer;
  function tellResponse({ target, "sf:status": status, "sf:response": response }: Response) {
    const request = keyOf(target[0]);
    return status === "withdrawn"
      ? { request, withdrawn: true }
      : { request, isFinished: response.isFinished, answers: response.answers.map(tellAnswer) };
  }
  function tellQuestion(item: Reply) {
    const { target, "sf:step": step, "sf:status": status } = item;
    return {
      request: keyOf(target[0]),
      ...(step !== undefined && { step }),
      question: textOf(item),
      ...tellFiles(item),
      ...(status === "withdrawn" && { withdrawn: true }),
    };
  }
  const tellToRequest = (item: Reply | Response) =>
    isResponse(item) ? tellResponse(item) : tellQuestion(item);
  const tellRequest = ({ request, answers, ...now }: RequestNow) => ({
    id: request["sf:request"].id,
    page: now.page,
    title: request["sf:request"].title,
    ...(now.agent !== undefined && { agent: now.agent }),
    ...(now.isReplaced && { isReplaced: true }),
    ...(now.isWithdrawn && { isWithdrawn: true }),
    isFinished: now.isFinished,
    answers: answers.map(tellAnswer),
  });
  const tellInRequest = ({ by, item }: RequestThread["messages"][number]) =>
    by === "agent"
      ? { by, text: textOf(item), at: item.created, status: item["sf:status"] }
      : { by, ...tellToRequest(item), at: item.created };
  const isReadByAgent = ({ thread }: KnownComment): boolean =>
    thread?.messages.findLast((one) => one.by === "user")?.readBy === agent;
  function openQuestionIn(thread: RequestThread) {
    const status = statusOf(thread);
    const question = thread.messages
      .flatMap((one) => (one.by === "user" && !isResponse(one.item) ? [one.item] : []))
      .findLast((item) => item["sf:status"] !== "withdrawn");
    return question && isUnfinished({ status }) ? [{ ...tellQuestion(question), status }] : [];
  }
  function tellBatch({ id, items }: WaitingBatch) {
    const responses = items.filter(isToRequest).map(tellToRequest);
    const comments = items.filter(hasBody).filter((item) => !isToRequest(item));
    return { id, comments: comments.map(tellItem), ...(responses.length > 0 && { responses }) };
  }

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
    batches: (batches: readonly WaitingBatch[]) => batches.map(tellBatch),
    requests: () => requestsNow(state).map(tellRequest),
    request(key: string) {
      const now = requestsNow(state).find(({ request }) => request.id === idOf(key));
      const thread = state.threads.get(now?.request.id ?? "");
      return (
        now &&
        thread &&
        isAboutRequest(thread) && {
          ...tellRequest(now),
          messages: thread.messages.map(tellInRequest),
        }
      );
    },
    unfinished: () => [
      ...[...known.values()].filter(isUnfinished).filter(isReadByAgent).map(tellShortly),
      ...requestsOldestFirst(state).filter(isOwn).flatMap(openQuestionIn),
    ],
    commentsOf: (batch: string) =>
      [...(state.batches.get(batch)?.threads ?? [])].filter((id) => !requests.has(id)).map(keyOf),
    idOf,
    keyOf,
  };
}
