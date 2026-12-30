import type { Spot } from "../../core/generated/feedback-log.ts";
import { addressHere } from "./describe.ts";

/** Where a mark is now, in pixels of the window. Undefined: not in this document, or gone. */
export function resolve({
  source,
  selector,
}: Spot): { element: Element; box: DOMRect } | undefined {
  const place = selector?.find((one) => one.type === "CssSelector");
  if (!place || source !== addressHere()) {
    return undefined;
  }
  const element = document.querySelector(place.value);
  if (!element?.checkVisibility()) {
    return undefined;
  }
  const box = element.getBoundingClientRect();
  const { refinedBy } = place;
  return {
    element,
    box: refinedBy?.type === "SvgSelector" ? pointIn(box, refinedBy.value) : box,
  };
}

// Why: a share of the element holds when the element has another size, and pixels do not.
function pointIn(box: DOMRect, svg: string): DOMRect {
  const [width = 1, height = 1] = numbersIn(/viewBox="0 0 ([\d.]+) ([\d.]+)"/, svg);
  const [x = 0, y = 0] = numbersIn(/d="M(-?[\d.]+) (-?[\d.]+)/, svg);
  return new DOMRect(
    box.x + (x / (width || 1)) * box.width,
    box.y + (y / (height || 1)) * box.height,
    0,
    0,
  );
}
const numbersIn = (pattern: RegExp, text: string): number[] =>
  (pattern.exec(text)?.slice(1) ?? []).map(Number);
