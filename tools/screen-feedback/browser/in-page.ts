import { watchPasswords } from "./surface/shown-passwords.ts";
import { openWithDelivery, type Reader } from "./with-delivery.ts";

export type { Arrival, Delivery } from "../core/deliver.ts";
export { picturesOf } from "../core/files.ts";
export type { Comment, Reply } from "../core/generated/feedback-log.ts";
export type { WaitingBatch } from "../core/query.ts";
export { wordsOf } from "../core/words.ts";
export type { Place, Thing, Things } from "./place.ts";
export type { Reader, ReadFile } from "./with-delivery.ts";

/**
 * Opens the tool in a page that sends the comments itself. Call it once for each page. "delivery"
 * gets one comment or reply at a time, again after a failure, always with the same id. What is not
 * sent waits in the browser under "name", also after a reload.
 */
export const openInPage = ({ name, ...reader }: Reader & { readonly name: string }): void =>
  openWithDelivery(reader, {
    nameOfStorage: `screen-feedback ${name}`,
    loadCamera: () => import("./picture/page-picture.ts"),
    wasPassword: watchPasswords(new AbortController().signal),
    isPointing: false,
    isAsked: true,
  });
