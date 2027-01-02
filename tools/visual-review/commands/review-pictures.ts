import { randomUUID } from "node:crypto";

import type { Answers } from "@melodic-software/local-web-server";
import { callerFolder } from "@melodic-software/screen-feedback/caller-folder.ts";
import {
  preloadScreenFeedback,
  scriptOfTool,
} from "@melodic-software/screen-feedback/http-handler.ts";

import { word } from "../browser/strings.ts";
import { requestFor } from "../node/ask-for-answers.ts";
import { ask, openInWindow } from "../node/feedback-command.ts";
import type { PictureCaptions } from "../node/generated/picture-captions.ts";
import type { ToolEvent } from "../node/generated/tool-event.ts";
import { serveReview } from "../node/serve-review.ts";

interface Given {
  readonly before?: string;
  readonly after: string;
  readonly captions?: PictureCaptions;
  readonly open: boolean;
  readonly port: number;
}
interface Doors {
  readonly tell: (event: ToolEvent) => void;
}

const withoutTool: Answers = {
  [`GET ${scriptOfTool}`]: () =>
    new Response("", { headers: { "content-type": "text/javascript" } }),
};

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

export async function run(given: Given, { tell }: Doors): Promise<ToolEvent> {
  const { captions, open: isOpened, ...folders } = given;
  const stopped = untilStopped();
  const title = captions?.title ?? word(given.before ? "page.title" : "page.title.pictures");
  using feedback = await preloadScreenFeedback(callerFolder);
  const { server, review, seen } = await serveReview({
    ...folders,
    title,
    captions: captions?.changes ?? [],
    feedback: isOpened ? { ...feedback.answers, ...withoutTool } : feedback.answers,
  });
  await using _served = server;
  const { address } = server;
  const count = review.changes.length;
  const request = count > 0 ? requestFor(review, seen) : undefined;
  if (request) {
    await ask(address, request);
  }
  const about = { address, changes: count, ...(request && { request: request.id }) };
  console.error(`Open ${address} (${title}). Ctrl+C ends it.`);
  const heard = `The answers come from "screen-feedback listen" in ${callerFolder}.`;
  tell(eventOf("opened", `${title}, ${count} to look at, is at ${address} ${heard}`, about));
  if (isOpened) {
    await openInWindow(address).catch((error: Error) => console.error(error.message));
  }
  await stopped;
  return eventOf("closed", `${title} is closed.`, about);
}
