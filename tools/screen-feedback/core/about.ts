import { pageAt } from "./address.ts";
import { originOf } from "./compose.ts";
import type { Comment, Spot } from "./generated/feedback-log.ts";
import { readSelectors, type Selectors } from "./selectors.ts";
import { kindOf } from "./shapes.ts";

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

function markedOn({ selector, "sf:covers": covers }: Spot): string {
  const { shape, seconds } = readSelectors(selector);
  const drawn = shape ? `a ${kindOf(shape)} in ` : "";
  const isSpot = shape && kindOf(shape) === "spot";
  const around = covers ? ` ${isSpot ? "on" : "around"} ${covers.join(" and ")}` : "";
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  // Why: only what lies in the drawing is meant then, and the words are of all that is around it.
  return `${drawn}${thingOf(selector, covers === undefined)}${around}${time}`;
}

function aboutSpot(comment: Comment, spot: Spot): string {
  const from = originOf(comment, spot);
  const what = from
    ? `an arrow from ${thingOf(from.selector)} to ${thingOf(spot.selector)}`
    : markedOn(spot);
  const frames = typeof spot.scope === "object" ? spot.scope : [];
  const outside = frames.map(({ selector }) => `in the frame ${readSelectors(selector).path}`);
  return [what, ...outside].join(", ");
}

/** What the marks are about, for a reader who does not see the page. Brackets show what of a longer text is meant. */
export const aboutOf = (comment: Comment): string =>
  comment.target.map((spot) => aboutSpot(comment, spot)).join("; ");

/** The page that the person sees in the browser, also for a mark in a frame. */
export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
