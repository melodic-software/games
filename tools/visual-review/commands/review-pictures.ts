import { randomUUID } from "node:crypto";

import { screenFeedback } from "@melodic-software/screen-feedback/http-handler.ts";

import { word } from "../browser/strings.ts";
import type { PictureCaptions } from "../node/generated/picture-captions.ts";
import type { ToolEvent } from "../node/generated/tool-event.ts";
import { serveReview } from "../node/serve-review.ts";

interface Given {
  readonly before?: string;
  readonly after: string;
  readonly captions?: PictureCaptions;
  readonly port: number;
}
interface Doors {
  readonly tell: (event: ToolEvent) => void;
}

function untilStopped(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => resolve());
  }
  return promise;
}

const eventOf = (
  what: "opened" | "closed",
  text: string,
  data: Record<string, unknown>,
): ToolEvent => ({
  format: "tool-event",
  version: 1,
  id: randomUUID(),
  name: `review.${what}`,
  at: Date.now(),
  from: "review-pictures",
  text,
  data,
});

export async function run({ captions, ...given }: Given, { tell }: Doors): Promise<ToolEvent> {
  const stopped = untilStopped();
  const folder = process.cwd();
  const title = captions?.title ?? word(given.before ? "page.title" : "page.title.pictures");
  const { server, review } = await serveReview({
    ...given,
    title,
    captions: captions?.changes ?? [],
    feedback: screenFeedback(folder),
  });
  await using _served = server;
  const { address } = server;
  const about = { address, changes: review.changes.length };
  console.error(`Open ${address} (${title}). Ctrl+C ends it.`);
  const heard = `What a person says there comes from "screen-feedback listen" in ${folder}.`;
  tell(eventOf("opened", `${title}, ${about.changes} changes, is at ${address} ${heard}`, about));
  await stopped;
  return eventOf("closed", `${title} is closed.`, about);
}
