import { pageAt } from "./address.ts";
import { originOf } from "./compose.ts";
import type { Comment, Target } from "./generated/feedback-log.ts";
import { readSelectors, type Selectors } from "./selectors.ts";

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

const articles = { point: "a", rectangle: "a", ellipse: "an", drawing: "a" } as const;

function markedOn({ selector, "sf:covers": covers }: Target): string {
  const { shape, seconds } = readSelectors(selector);
  const drawn = shape ? `${articles[shape.kind]} ${shape.kind} in ` : "";
  const around = covers
    ? ` ${shape?.kind === "point" ? "on" : "around"} ${covers.join(" and ")}`
    : "";
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  return `${drawn}${thingOf(selector, covers === undefined)}${around}${time}`;
}

function aboutTarget(comment: Comment, target: Target): string {
  const from = originOf(comment, target);
  const what = from
    ? `an arrow from ${thingOf(from.selector)} to ${thingOf(target.selector)}`
    : markedOn(target);
  const frames = typeof target.scope === "object" ? target.scope : [];
  const outside = frames.map(({ selector }) => `in the frame ${readSelectors(selector).path}`);
  return [what, ...outside].join(", ");
}

export const aboutOf = (comment: Comment): string =>
  comment.target.map((target) => aboutTarget(comment, target)).join("; ");

export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
