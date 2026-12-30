import { pageAt } from "./address.ts";
import { originOf } from "./compose.ts";
import type { Comment, Target } from "./generated/feedback-log.ts";
import { ownKindOf } from "./own-targets.ts";
import { readSelectors, type Selectors } from "./selectors.ts";
import { kindOf } from "./shapes.ts";

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

const ownKinds = { callout: "your callout", tool: "the feedback tool," };

function markedOn(target: Target): string {
  const { selector, "sf:covers": covers } = target;
  const own = ownKindOf(target);
  if (own) {
    return `${ownKinds[own]} ${thingOf(selector)}`;
  }
  const { shape, seconds } = readSelectors(selector);
  const drawn = shape ? `a ${kindOf(shape)} in ` : "";
  const isPoint = shape && kindOf(shape) === "point";
  const around = covers ? ` ${isPoint ? "on" : "around"} ${covers.join(" and ")}` : "";
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  // Why: only what lies in the drawing is meant then, and the words are of all that is around it.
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

/** What the marks are about, for a reader who does not see the page. Brackets show what of a longer text is meant. */
export const aboutOf = (comment: Comment): string =>
  comment.target.map((target) => aboutTarget(comment, target)).join("; ");

/** The page that the person sees in the browser, also for a mark in a frame. */
export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
