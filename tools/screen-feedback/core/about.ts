import type { Comment, Target } from "./generated/feedback-log.ts";

type Selectors = NonNullable<Target["selector"]>;

const elementIn = (selectors: Selectors | undefined) =>
  selectors?.find((one) => one.type === "CssSelector");

function aboutTarget({ selector, scope }: Target): string {
  const element = elementIn(selector);
  const quote = selector?.find((one) => one.type === "TextQuoteSelector");
  const said = quote ? `"${quote.prefix ?? ""}[${quote.exact}]${quote.suffix ?? ""}"` : undefined;
  const place = element?.refinedBy ? `a point in ${element.value}` : element?.value;
  const target = [place, said].filter(Boolean).join(", ") || "the whole page";
  const frames = typeof scope === "object" ? scope : [];
  const around = frames.map((frame) => `in the frame ${elementIn(frame.selector)?.value}`);
  return [target, ...around].join(", ");
}

export const aboutOf = ({ target }: Comment): string => target.map(aboutTarget).join("; ");

export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return around ?? source;
}
