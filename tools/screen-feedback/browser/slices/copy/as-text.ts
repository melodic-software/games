import { attachmentsOf } from "#core/files.ts";
import type { AgentReply, Reply } from "#core/generated/feedback-log.ts";
import type { KnownComment } from "#core/query.ts";
import { textOf } from "#core/text.ts";

import { nameOfMark } from "../../name-of-mark.ts";
import { saidIn } from "../../said-in.ts";
import { word } from "../../strings.ts";

const isReply = (item: { readonly motivation: string }): item is AgentReply | Reply =>
  item.motivation === "replying";

function linesOf({ number, comment, status, thread, drafts }: KnownComment): string[] {
  const said = [...(thread?.messages ?? []), ...drafts.map((item) => ({ by: "user", item }))];
  const replies = new Map(
    said.filter(({ item }) => isReply(item)).map((one) => [one.item.id, one]),
  );
  const files = attachmentsOf(comment).map(({ label }) => label);
  return [
    `${number}. ${nameOfMark(comment)}: ${saidIn(comment)} (${word(`status.${status}`)})`,
    ...(files.length > 0 ? [`   ${word("files.title")}: ${files.join(", ")}`] : []),
    ...[...replies.values()].map(
      ({ by, item }) => `   ${word(by === "agent" ? "thread.agent" : "said.you")}: ${textOf(item)}`,
    ),
  ];
}
export const commentsAsText = (all: readonly KnownComment[]): string =>
  [...Map.groupBy(all, ({ page }) => page)]
    .map(([page, comments]) => [page, ...comments.flatMap(linesOf)].join("\n"))
    .join("\n\n");
