import { aboutOf } from "#core/about.ts";
import { claimOf } from "#core/callout.ts";
import { attachmentsOf } from "#core/files.ts";
import type { AgentReply, Comment, Reply } from "#core/generated/feedback-log.ts";
import type { State } from "#core/log.ts";
import type { KnownComment } from "#core/query.ts";
import { readSelectors } from "#core/selectors.ts";
import { boxAround } from "#core/shapes.ts";
import { textOf } from "#core/text.ts";

import { nameOfMark } from "../../name-of-mark.ts";
import { saidIn } from "../../said-in.ts";
import { word } from "../../strings.ts";

const isReply = (item: { readonly motivation: string }): item is AgentReply | Reply =>
  item.motivation === "replying";

type Claims = Parameters<typeof aboutOf>[1];

function positionIn(target: Comment["target"][number]): string[] {
  const { shape } = readSelectors(target.selector);
  if (!shape) {
    return [];
  }
  const { size, kind } = shape;
  const { x, y, width, height } = boxAround(shape.points);
  const across = (pixels: number): number => Math.round((100 * pixels) / size.width);
  const down = (pixels: number): number => Math.round((100 * pixels) / size.height);
  const [left, top] = [across(x), down(y)];
  return [
    kind === "point"
      ? word("copy.point", { x: left, y: top })
      : word("copy.area", { left, right: across(x + width), top, bottom: down(y + height) }),
  ];
}
function linesOf(
  { number, comment, status, thread, drafts }: KnownComment,
  claims: Claims,
): string[] {
  const said = [...(thread?.messages ?? []), ...drafts.map((item) => ({ by: "user", item }))];
  const replies = new Map(
    said.filter(({ item }) => isReply(item)).map((one) => [one.item.id, one]),
  );
  const files = attachmentsOf(comment).map(({ label }) => label);
  const isMarked = comment.target.some(({ selector }) => selector !== undefined);
  const place = [aboutOf(comment, claims), ...comment.target.flatMap(positionIn)].join("; ");
  return [
    `${number}. ${nameOfMark(comment)}: ${saidIn(comment)} (${word(`status.${status}`)})`,
    ...(isMarked ? [`   ${word("copy.place")}: ${place}`] : []),
    ...(files.length > 0 ? [`   ${word("files.title")}: ${files.join(", ")}`] : []),
    ...[...replies.values()].map(
      ({ by, item }) => `   ${word(by === "agent" ? "thread.agent" : "said.you")}: ${textOf(item)}`,
    ),
  ];
}
export function commentsAsText(
  all: readonly KnownComment[],
  { calloutsByPage }: Pick<State, "calloutsByPage">,
): string {
  const claims: Claims = new Map(
    [...calloutsByPage.values()].flatMap(({ callouts }) =>
      callouts.map((one) => [one.id, claimOf(one)] as const),
    ),
  );
  return [...Map.groupBy(all, ({ page }) => page)]
    .map(([page, comments]) =>
      [page, ...comments.flatMap((one) => linesOf(one, claims))].join("\n"),
    )
    .join("\n\n");
}
