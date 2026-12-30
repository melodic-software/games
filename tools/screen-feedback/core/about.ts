import { pageAt } from "./address.ts";
import type { Comment, Spot } from "./generated/feedback-log.ts";

type Selectors = NonNullable<Spot["selector"]>;

const elementIn = (selectors: Selectors | undefined) =>
  selectors?.find((one) => one.type === "CssSelector");

function aboutSpot({ selector, scope }: Spot): string {
  const element = elementIn(selector);
  const quote = selector?.find((one) => one.type === "TextQuoteSelector");
  const said = quote ? `"${quote.prefix ?? ""}[${quote.exact}]${quote.suffix ?? ""}"` : undefined;
  const place = element?.refinedBy ? `a spot in ${element.value}` : element?.value;
  const spot = [place, said].filter(Boolean).join(", ") || "the whole page";
  const frames = typeof scope === "object" ? scope : [];
  const around = frames.map((frame) => `in the frame ${elementIn(frame.selector)?.value}`);
  return [spot, ...around].join(", ");
}

/** What the marks are about, for a reader who does not see the page. Brackets show what of a longer text is meant. */
export const aboutOf = ({ target }: Comment): string => target.map(aboutSpot).join("; ");

/** The page that the person sees in the browser, also for a mark in a frame. */
export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
