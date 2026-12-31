import { pageAt } from "./address.ts";
import { originOf } from "./compose.ts";
import type { Comment, Target } from "./generated/feedback-log.ts";
import { readSelectors, type Selectors } from "./selectors.ts";
import { kindOf } from "./shapes.ts";

type Place = Pick<Target, "selector" | "scope" | "sf:covers">;

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

function markedOn({ selector, "sf:covers": covers }: Place): string {
  const { shape, seconds } = readSelectors(selector);
  const drawn = shape ? `a ${kindOf(shape)} in ` : "";
  const isPoint = shape && kindOf(shape) === "point";
  const around = covers ? ` ${isPoint ? "on" : "around"} ${covers.join(" and ")}` : "";
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  return `${drawn}${thingOf(selector, covers === undefined)}${around}${time}`;
}

function aboutTarget(comment: Comment, target: Target): string {
  const from = originOf(comment, target);
  const what = from
    ? `an arrow from ${thingOf(from.selector)} to ${thingOf(target.selector)}`
    : markedOn(target);
  return withFrames(what, target);
}
function withFrames(what: string, { scope }: Place): string {
  const frames = typeof scope === "object" ? scope : [];
  const outside = frames.map(({ selector }) => `in the frame ${readSelectors(selector).path}`);
  return [what, ...outside].join(", ");
}
export const aboutPlace = (place: Place): string => withFrames(markedOn(place), place);

export const aboutOf = (comment: Comment): string =>
  comment.target.map((target) => aboutTarget(comment, target)).join("; ");

export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
