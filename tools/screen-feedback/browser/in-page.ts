import { watchPasswords } from "./surface/shown-passwords.ts";
import { type Destination, openWithDelivery } from "./with-delivery.ts";

export type { Arrival, Delivery } from "../core/deliver.ts";
export { picturesOf } from "../core/files.ts";
export type { Comment, Reply } from "../core/generated/feedback-log.ts";
export type { WaitingBatch } from "../core/query.ts";
export { textOf } from "../core/text.ts";
export type { Adapter, DrawnObjects, ObjectOnCanvas } from "./adapter.ts";
export type { Destination, ReadFile } from "./with-delivery.ts";

/**
 * Opens the tool in a page that sends the comments itself. Call it once for each page. "delivery"
 * gets one comment or reply at a time, again after a failure, always with the same id. What is not
 * sent waits in the browser under "storageName", also after a reload.
 */
export const openInPage = ({
  storageName,
  ...destination
}: Destination & { readonly storageName: string }): void =>
  openWithDelivery(destination, {
    storageName: `screen-feedback ${storageName}`,
    loadCamera: () => import("./picture/page-picture.ts"),
    wasPassword: watchPasswords(new AbortController().signal),
    isPointing: false,
    isAsked: true,
  });
