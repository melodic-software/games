import type { Comment, Spot } from "./generated/feedback-log.ts";

const aboutSpot = ({ selector }: Spot): string => {
  const element = selector?.find((one) => one.type === "CssSelector");
  const quote = selector?.find((one) => one.type === "TextQuoteSelector");
  const said = quote ? `"${quote.prefix ?? ""}[${quote.exact}]${quote.suffix ?? ""}"` : undefined;
  const place = element?.refinedBy ? `a spot in ${element.value}` : element?.value;
  return [place, said].filter(Boolean).join(", ") || "the whole page";
};

/** What the marks are about, for a reader who does not see the page. Brackets show what of a longer text is meant. */
export const aboutOf = ({ target }: Comment): string => target.map(aboutSpot).join("; ");
