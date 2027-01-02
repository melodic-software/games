import { mistakesIn } from "../core/check-request.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { commentAtPlace as commentOn, type MarkedPlace } from "../core/marked-place.ts";
import { lineFor } from "../core/mistake.ts";
import type { FromPage } from "./from-page.ts";
import { type KeptByPage, openKeptByPage } from "./kept-by-page.ts";
import { urlHere } from "./surface/describe.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";
import { unlessToolAround } from "./tool-around.ts";
import { type Destination, openWithDelivery } from "./with-delivery.ts";
import type { AroundSession } from "./with-session.ts";

export { type DeliveredReply, isResponse } from "../core/annotation.ts";
export { kindOf } from "../core/comment-kind.ts";
export type { Arrival, Delivery } from "../core/deliver.ts";
export { picturesOf } from "../core/files.ts";
export type { Comment, Reply, Response } from "../core/generated/feedback-log.ts";
export { type MarkedPlace, markedPlaceOf } from "../core/marked-place.ts";
export type { CommentsOfPage } from "../core/storage-of-page.ts";
export { textOf } from "../core/text.ts";
export type { FromPage } from "./from-page.ts";
export type { KeptByPage } from "./kept-by-page.ts";
export type { Destination, ReadFile } from "./with-delivery.ts";

interface SentByPage extends Destination, FromPage {
  readonly storageName: string;
}
type Said = Parameters<typeof commentOn>[2];

/** Makes a comment of what the page kept of it. */
export const commentAtPlace = (object: MarkedPlace, said: Said): Comment =>
  commentOn(urlHere(), object, said);

/**
 * Opens the tool in a page that sends the comments itself. Call it once for each page. "delivery"
 * gets one comment, reply or answer at a time, again after a failure, always with the same "id", so
 * whoever receives it keeps one of each. What is not sent waits in the browser under "storageName",
 * also after a reload. "request" asks the person something, and "callouts" explain the page. Both
 * stay until a later call gives others or none. "isResponse" says that an item answers the request:
 * it has "sf:response" instead of a text, and "request" beside it is the id of your request. What
 * the person takes back comes once more with "sf:status": "withdrawn". A delivery with "onReply"
 * also brings replies to what was sent, and the person sees them at their comment. "loadCamera" is
 * () => import("@melodic-software/screen-feedback/page-picture.ts"). Without it the page is smaller,
 * and the only pictures are those of its own "screenshot" in browser/adapter.ts.
 *
 * With "comments" in place of "delivery", the page keeps the comments itself, such as with its own
 * answer, and nothing is sent. Then the person sees only the marks and the comment that is open, and
 * the page begins each comment with "startComment" of browser/adapter.ts. "markedPlaceOf", "kindOf"
 * and "textOf" read a comment, and "commentAtPlace" makes one again for "read".
 */
export function openInPage(given: SentByPage | KeptByPage): void {
  const around = { wasPassword: watchPasswords(new AbortController().signal), isPointing: false };
  if ("comments" in given) {
    openKeptByPage(given, { ...around, isAsked: false });
  } else {
    unlessToolAround(() => openSentByPage(given, { ...around, isAsked: true }));
  }
}

const openSentByPage = (
  { storageName, request, callouts, ...destination }: SentByPage,
  around: AroundSession,
): void =>
  openWithDelivery(destination, {
    ...around,
    storageName: `screen-feedback ${storageName}`,
    async fromPage(offered) {
      const mistakes = request ? mistakesIn(request, offered) : [];
      if (mistakes.length > 0) {
        throw new Error(mistakes.map(lineFor).join("\n"));
      }
      return { ...(request && { request }), ...(callouts && { callouts }) };
    },
  });
