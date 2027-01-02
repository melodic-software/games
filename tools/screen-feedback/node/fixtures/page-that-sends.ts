import { isResponse, openInPage, picturesOf, textOf } from "../../browser/in-page.ts";
import type { DeliveredReply } from "../../core/annotation.ts";
import type { FeedbackRequest } from "../../core/generated/feedback-request.ts";

export interface Report {
  readonly id: string;
  readonly text?: string;
  readonly request?: string;
  readonly answers?: readonly unknown[];
  readonly pictures: readonly number[];
}
interface Page {
  readonly isOffline: boolean;
  readonly bringsReplies?: boolean;
  readonly asked?: FeedbackRequest;
  sendReport(report: Report): Promise<void>;
}
const page = globalThis as unknown as Page;

openInPage({
  storageName: "sample",
  destination: "the makers of the sample",
  loadCamera: () => import("../../browser/picture/page-picture.ts"),
  ...(page.asked && { request: page.asked }),
  delivery: (readFile) => ({
    outlivesPage: () => false,
    async send({ id, item, request }) {
      if (page.isOffline) {
        return { status: "unknown" };
      }
      const files = await Promise.all(picturesOf(item).map((one) => readFile(one.id)));
      const pictures = files.map((content) => content?.length ?? 0);
      const said = isResponse(item)
        ? { ...(request !== undefined && { request }), answers: item["sf:response"].answers }
        : { text: textOf(item) };
      await page.sendReport({ id, ...said, pictures });
      return { status: "accepted" };
    },
    ...(page.bringsReplies === true && {
      onReply: (hear: (reply: DeliveredReply) => void) =>
        addEventListener("reply", (event) => hear((event as CustomEvent<DeliveredReply>).detail)),
    }),
  }),
});
