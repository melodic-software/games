import { mistakesIn } from "../core/check-request.ts";
import { lineFor } from "../core/mistake.ts";
import type { FromAuthor } from "./from-author.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";
import { type Destination, openWithDelivery } from "./with-delivery.ts";

export { type DeliveredReply, isResponse } from "../core/annotation.ts";
export type { Arrival, Delivery } from "../core/deliver.ts";
export { picturesOf } from "../core/files.ts";
export type { Comment, Reply, Response } from "../core/generated/feedback-log.ts";
export { textOf } from "../core/text.ts";
export type { FromAuthor } from "./from-author.ts";
export type { Destination, ReadFile } from "./with-delivery.ts";

/**
 * Opens the tool in a page that sends the comments itself. Call it once for each page. "delivery"
 * gets one comment, reply or answer at a time, again after a failure, always with the same "id", so
 * whoever receives it keeps one of each. What is not sent waits in the browser under "storageName",
 * also after a reload. "request" asks the person something, and "callouts" explain the page. Both
 * stay until a later call gives others or none. "isResponse" says that an item answers the request:
 * it has "sf:response" instead of a text, and "request" beside it is the id of your request. What
 * the person takes back comes once more with "sf:status": "withdrawn". A delivery with "onReply"
 * also brings replies to what was sent, and the person sees them at their comment.
 */
export const openInPage = ({
  storageName,
  request,
  callouts,
  ...destination
}: Destination & FromAuthor & { readonly storageName: string }): void =>
  openWithDelivery(destination, {
    storageName: `screen-feedback ${storageName}`,
    loadCamera: () => import("./picture/page-picture.ts"),
    wasPassword: watchPasswords(new AbortController().signal),
    isPointing: false,
    isAsked: true,
    async fromAuthor(offered) {
      const mistakes = request ? mistakesIn(request, offered) : [];
      if (mistakes.length > 0) {
        throw new Error(mistakes.map(lineFor).join("\n"));
      }
      return { ...(request && { request }), ...(callouts && { callouts }) };
    },
  });
