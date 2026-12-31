import { aboutOf } from "./about.ts";
import { hasBody, type Item, isResponse } from "./annotation.ts";
import { claimOf } from "./callout.ts";
import { kindOf } from "./comment-kind.ts";
import { isOrigin } from "./compose.ts";
import type { AgentSession } from "./contracts.ts";
import { detailsOf } from "./details.ts";
import { attachmentsOf, type NoPicture, snapshotsOf } from "./files.ts";
import type { Comment, Reply, Response } from "./generated/feedback-log.ts";
import {
  emptyState,
  isAboutRequest,
  merge,
  type RequestThread,
  statusOf,
  type Thread,
  threadIdOf,
} from "./log.ts";
import { namesOf } from "./names.ts";
import { isUnfinished, type KnownComment, knownComments, type WaitingBatch } from "./query.ts";
import { type RequestNow, requestsNow, requestsOldestFirst } from "./request-now.ts";
import type { AnswerToRequest } from "./response.ts";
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
  const requests = new Map(
    requestsOldestFirst(state).map(({ request }) => [request.id, request["sf:request"].id]),
  );
  const keys = new Map([...[...names].map(([id, { key }]) => [id, key] as const), ...requests]);
  const ids = new Map([...keys].map(([id, key]) => [key, id]));
  const claims = new Map(
    facts.flatMap((fact) =>
      fact.type === "explained" ? fact.callouts.map((one) => [one.id, claimOf(one)] as const) : [],
    ),
  );
  const idOf = (key: string): string | undefined => ids.get(key);
  const keyOf = (comment: string): string => keys.get(comment) ?? comment;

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
  function tellKind(comment: Comment) {
    const kind = kindOf(comment);
    return kind !== undefined && { kind };
  }
  const tellComment = (comment: Comment) => ({
    ...tellName(comment.id),
    ...tellKind(comment),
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
    ...tellKind(comment),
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
      question: wordsOf(item),
      ...tellFiles(item),
      ...(status === "withdrawn" && { withdrawn: true }),
    };
  }
  const tellToRequest = (item: Reply | Response) =>
    isResponse(item) ? tellResponse(item) : tellQuestion(item);
  const tellRequest = ({ request, page, isReplaced, isFinished, answers }: RequestNow) => ({
    id: request["sf:request"].id,
    page,
    title: request["sf:request"].title,
    ...(isReplaced && { isReplaced }),
    isFinished,
    answers: answers.map(tellAnswer),
  });
  const tellInRequest = ({ by, item }: RequestThread["messages"][number]) =>
    by === "agent"
      ? { by, words: wordsOf(item), at: item.created, status: item["sf:status"] }
      : { by, ...tellToRequest(item), at: item.created };
  function openQuestionIn(thread: RequestThread) {
    const status = statusOf(thread);
    const question = thread.messages
      .flatMap((one) => (one.by === "person" && !isResponse(one.item) ? [one.item] : []))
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
      const now = requestsNow(state).findLast(({ request }) => request["sf:request"].id === key);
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
      ...[...known.values()].filter(isUnfinished).map(tellShortly),
      ...requestsOldestFirst(state).flatMap(openQuestionIn),
    ],
    commentsOf: (batch: string) =>
      [...(state.batches.get(batch)?.threads ?? [])].filter((id) => !requests.has(id)).map(keyOf),
    idOf,
    keyOf,
  };
}
