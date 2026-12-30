import { pageAt, withoutSecrets } from "../../core/address.ts";
import { newId } from "../../core/annotation.ts";
import type { Origin, Spot } from "../../core/generated/feedback-log.ts";
import { quoteOf } from "../../core/moment.ts";
import { atTime, type Selectors, withName } from "../../core/selectors.ts";
import { type Point, svgOf } from "../../core/shapes.ts";
import type { FrameHere } from "../../core/wire.ts";
import { type PageText, type Part, readPage } from "./page-text.ts";
import { pictureBox } from "./picture-box.ts";
import { drawn, thingsIn } from "./things.ts";

type SpotHere = Omit<Spot, "state">;
interface Drawing {
  readonly points: readonly Point[];
  readonly isClosed: boolean;
}

const row = "tr, li, [role=row], [role=listitem], [role=option]";
/** The same words can stand in every row, so a row says which of them are meant. */
export const rowAround = (element: Element): Element => element.closest(row) ?? element;
const testId = "data-testid";
// Why: an id that a framework counts up is another one after the next start.
const countedId = /\d{3,}|^[:_]|^(?:radix|headlessui|react)/i;
export const mostLettersOfQuote = 200;
const lettersOfBeginning = 80;
const mostLettersOfName = 80;
const mostLettersOfSelection = 1000;

export const addressHere = (): string => withoutSecrets(location.href);
export const isHere = (address: string): boolean => pageAt(address) === pageAt(addressHere());
const here = () => ({ type: "SpecificResource", source: addressHere() }) as const;

/** Says which element is meant in ways that also hold after a change of the page. */
export function describe(element: Element, point: Point): SpotHere {
  const isSpot = isOnlySurface(element);
  return {
    ...here(),
    id: newId(),
    selector: selectorsOf(element, isSpot ? { points: [point], isClosed: false } : undefined),
  };
}
/** Something drawn on the page, with what lies in it. */
export function describeDrawing(drawing: Drawing, box: DOMRect, host: Element): SpotHere {
  const { thing, covers } = thingsIn(box, host);
  const [first, ...others] = covers.map(selectorOf);
  return {
    ...here(),
    id: newId(),
    selector: selectorsOf(thing, drawing),
    ...(first !== undefined && { "sf:covers": [first, ...others] }),
  };
}
/** Both ends of an arrow are points, because it can lead from one place in a thing to another. */
export function describeArrow(
  from: { readonly thing: Element; readonly point: Point },
  to: { readonly thing: Element; readonly point: Point },
): { spot: SpotHere; about: Origin } {
  const at = ({ thing, point }: typeof from): Selectors =>
    selectorsOf(thing, { points: [point], isClosed: false });
  const spot = { ...here(), id: newId(), selector: at(to) };
  return {
    spot,
    about: { ...here(), purpose: "linking", selector: at(from), "sf:at": spot.id },
  };
}
/** Undefined: there are no words in it that may be read. */
export function describeWords(range: Range): SpotHere | undefined {
  const text = readPage();
  const part = text.partIn(range);
  if (!part) {
    return undefined;
  }
  const { commonAncestorContainer: around } = range;
  const holder = around instanceof Element ? around : around.parentElement;
  const isLong = part.end - part.start > mostLettersOfSelection;
  return {
    ...here(),
    id: newId(),
    selector: isLong && holder ? selectorsOf(holder) : [quoteOf(text.page, part)],
  };
}

/** Says which of its frames a page means. The address of what stands in it can be the same in two of them. */
export const describeFrame = (element: Element): FrameHere => ({
  ...here(),
  selector: [{ type: "CssSelector", value: selectorOf(element) }],
});

function isOnlySurface(element: Element): boolean {
  const { partOf } = readPage();
  const part = partOf(element);
  const isLong = !part || part.end - part.start > mostLettersOfQuote;
  return (
    element.matches(drawn) ||
    (isLong && element.childElementCount > 0 && nameOf(element) === undefined) ||
    element === document.documentElement
  );
}

function selectorsOf(element: Element, drawing?: Drawing): Selectors {
  const path = selectorOf(element);
  const shape = drawing && {
    type: "SvgSelector" as const,
    value: shapeOn(element, drawing),
  };
  const time =
    element instanceof HTMLVideoElement
      ? { ...atTime(element.currentTime), ...(shape && { refinedBy: shape }) }
      : undefined;
  const refinedBy = time ?? shape;
  const quote = quoteFrom(element, readPage(), path.includes(":nth-of-type("));
  const name = quote ? undefined : nameOf(element);
  return [
    { type: "CssSelector", value: path, ...(refinedBy && { refinedBy }) },
    ...(quote ? [quote] : []),
    ...(name === undefined ? [] : [withName(element.role ?? element.localName, name)]),
  ];
}

function shapeOn(element: Element, { points, isClosed }: Drawing): string {
  const { x, y, width, height } = pictureBox(element);
  return svgOf({
    points: points.map((point) => ({ x: point.x - x, y: point.y - y })),
    isClosed,
    size: { width, height },
  });
}

const isAlone = (selector: string): boolean => document.querySelectorAll(selector).length === 1;

function ownName(element: Element): string | undefined {
  const { id } = element;
  const test = element.getAttribute(testId);
  const names = [
    ...(id && !countedId.test(id) ? [`#${CSS.escape(id)}`] : []),
    ...(test ? [`[${testId}="${CSS.escape(test)}"]`] : []),
  ];
  return names.find(isAlone);
}

function selectorOf(element: Element): string {
  const steps: string[] = [];
  for (let at: Element | null = element; at; at = at.parentElement) {
    const name = ownName(at);
    if (name) {
      return [name, ...steps].join(" > ");
    }
    const { localName, parentElement } = at;
    const same = [...(parentElement?.children ?? [])].filter((one) => one.localName === localName);
    // Why: a frame that is added later must not change what the one before it is called.
    const isNumbered = same.length > 1 || localName === "iframe";
    const nth = isNumbered ? `:nth-of-type(${same.indexOf(at) + 1})` : "";
    steps.unshift(`${CSS.escape(localName)}${nth}`);
  }
  return steps.join(" > ");
}

/** What a thing without words is called, for people who do not see it. */
export function nameOf(element: Element): string | undefined {
  if (element.closest("[data-private]")) {
    return undefined;
  }
  return ["aria-label", "alt", "title", "placeholder"]
    .map((one) => element.getAttribute(one)?.trim().slice(0, mostLettersOfName))
    .find(Boolean);
}

// Why: only the beginning of a long text is quoted. It says which of several things is meant.
function quoteFrom(element: Element, { page, partOf }: PageText, isNumbered: boolean) {
  const part = partOf(element);
  const isLong = part && part.end - part.start > mostLettersOfQuote;
  if (!part || (isLong && !isNumbered)) {
    return undefined;
  }
  const around = rowAround(element);
  return isLong
    ? quoteOf(page, beginningOf(page, part))
    : quoteOf(page, part, partOf(around) ?? part);
}
const beginningOf = (page: string, { start }: Part): Part => ({
  start,
  end: Math.max(page.lastIndexOf(" ", start + lettersOfBeginning), start + 1),
});
