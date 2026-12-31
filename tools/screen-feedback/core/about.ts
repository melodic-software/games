import { pageAt } from "./address.ts";
import { isAround } from "./around.ts";
import { originOf } from "./compose.ts";
import type { Comment, Target } from "./generated/feedback-log.ts";
import { readSelectors, type Selectors, thingsOf } from "./selectors.ts";

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

const articles = { point: "a", rectangle: "a", ellipse: "an", drawing: "a" } as const;

function markedOn(target: Target): string {
  const { selector, "sf:covers": covers = [] } = target;
  const { path, shape, seconds } = readSelectors(selector);
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  const drawn = shape ? `${articles[shape.kind]} ${shape.kind}` : "";
  const things = thingsOf(target);
  if (shape && (things.length > 1 || isAround(shape))) {
    const container = things.length > 1 ? `, in ${path}` : "";
    return `${drawn} around ${things.map((one) => thingOf(one)).join(" and ")}${container}${time}`;
  }
  const parts = covers.filter((one) => typeof one === "string");
  const part = parts.length > 0 ? ` on ${parts.join(" and ")}` : "";
  return `${drawn && `${drawn} in `}${thingOf(selector, parts.length === 0)}${part}${time}`;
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
