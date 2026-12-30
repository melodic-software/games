import type { Comment, Spot } from "./generated/feedback-log.ts";

type Around = Spot["scope"];
type Selectors = NonNullable<Spot["selector"]>;

const elementIn = (selectors: Selectors | undefined) =>
  selectors?.find((one) => one.type === "CssSelector");

function* framesAround(scope: Around): Generator<Exclude<Around, string | undefined>> {
  for (let at = scope; typeof at === "object"; at = at.scope) {
    yield at;
  }
}

function aboutSpot({ selector, scope }: Spot): string {
  const element = elementIn(selector);
  const quote = selector?.find((one) => one.type === "TextQuoteSelector");
  const said = quote ? `"${quote.prefix ?? ""}[${quote.exact}]${quote.suffix ?? ""}"` : undefined;
  const place = element?.refinedBy ? `a spot in ${element.value}` : element?.value;
  const spot = [place, said].filter(Boolean).join(", ") || "the whole page";
  const frames = [...framesAround(scope)].map((one) => elementIn(one.selector)?.value);
  return [spot, ...frames.map((frame) => `in the frame ${frame}`)].join(", ");
}

/** What the marks are about, for a reader who does not see the page. Brackets show what of a longer text is meant. */
export const aboutOf = ({ target }: Comment): string => target.map(aboutSpot).join("; ");

/** The address that the person sees in the browser, also for a mark in a frame. */
export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const outermost = [...framesAround(scope)].at(-1);
  return outermost?.source ?? (typeof scope === "string" ? scope : source);
}
