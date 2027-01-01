import { mistakesIn } from "../core/check-request.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { commentAtPlace as commentOn, type MarkedPlace } from "../core/marked-place.ts";
import { lineFor } from "../core/mistake.ts";
import type { FromAuthor } from "./from-author.ts";
import { type KeptByPage, openKeptByPage } from "./kept-by-page.ts";
import { urlHere } from "./surface/describe.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";
import { type Destination, openWithDelivery } from "./with-delivery.ts";

export { type DeliveredReply, isResponse } from "../core/annotation.ts";
export { kindOf } from "../core/comment-kind.ts";
export type { Arrival, Delivery } from "../core/deliver.ts";
export { picturesOf } from "../core/files.ts";
export type { Comment, Reply, Response } from "../core/generated/feedback-log.ts";
export { type MarkedPlace, markedPlaceOf } from "../core/marked-place.ts";
export type { CommentsOfPage } from "../core/storage-of-page.ts";
export { textOf } from "../core/text.ts";
export type { FromAuthor } from "./from-author.ts";
export type { KeptByPage } from "./kept-by-page.ts";
export type { Destination, ReadFile } from "./with-delivery.ts";

interface SentByPage extends Destination, FromAuthor {
  readonly storageName: string;
}
type Said = Parameters<typeof commentOn>[2];

/** Makes a comment of what the page kept of it. */
export const commentAtPlace = (object: MarkedPlace, said: Said): Comment =>
  commentOn(urlHere(), object, said);

const around = () => ({
  loadCamera: () => import("./picture/page-picture.ts"),
  wasPassword: watchPasswords(new AbortController().signal),
  isPointing: false,
});

/**
 * Opens the tool in a page that sends the comments itself. Call it once for each page. "delivery"
 * gets one comment, reply or answer at a time, again after a failure, always with the same "id", so
 * whoever receives it keeps one of each. What is not sent waits in the browser under "storageName",
 * also after a reload. "request" asks the person something, and "callouts" explain the page. Both
 * stay until a later call gives others or none. "isResponse" says that an item answers the request:
 * it has "sf:response" instead of a text, and "request" beside it is the id of your request. What
 * the person takes back comes once more with "sf:status": "withdrawn". A delivery with "onReply"
 * also brings replies to what was sent, and the person sees them at their comment.
 *
 * With "comments" in place of "delivery", the page keeps the comments itself, such as with its own
 * answer, and nothing is sent. Then the person sees only the marks and the comment that is open, and
 * the page begins each comment with "startComment" of browser/adapter.ts. "markedPlaceOf", "kindOf"
 * and "textOf" read a comment, and "commentAtPlace" makes one again for "read".
 */
export function openInPage(given: SentByPage | KeptByPage): void {
  if ("comments" in given) {
    openKeptByPage(given, { ...around(), isAsked: false });
  } else {
    openSentByPage(given);
  }
}

const openSentByPage = ({ storageName, request, callouts, ...destination }: SentByPage): void =>
  openWithDelivery(destination, {
    ...around(),
    storageName: `screen-feedback ${storageName}`,
    isAsked: true,
    async fromAuthor(offered) {
      const mistakes = request ? mistakesIn(request, offered) : [];
      if (mistakes.length > 0) {
        throw new Error(mistakes.map(lineFor).join("\n"));
      }
      return { ...(request && { request }), ...(callouts && { callouts }) };
    },
  });
