import { mistakesIn } from "../core/check-request.ts";
import { lineFor } from "../core/mistake.ts";
import type { FromAuthor } from "./from-author.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";
import { type Destination, openWithDelivery } from "./with-delivery.ts";

export type { Arrival, Delivery } from "../core/deliver.ts";
export { picturesOf } from "../core/files.ts";
export type { Comment, Reply } from "../core/generated/feedback-log.ts";
export type { WaitingBatch } from "../core/query.ts";
export { textOf } from "../core/text.ts";
export type { Adapter, DrawnObjects } from "./adapter.ts";
export type { FromAuthor } from "./from-author.ts";
export type { Destination, ReadFile } from "./with-delivery.ts";

/**
 * Opens the tool in a page that sends the comments itself. Call it once for each page. "delivery"
 * gets one comment or reply at a time, again after a failure, always with the same id. What is not
 * sent waits in the browser under "storageName", also after a reload. "request" asks the person
 * something, and "callouts" explain the page. Both stay until a later call gives others or none.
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
