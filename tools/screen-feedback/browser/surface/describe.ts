import { pageAt, withoutSecrets } from "../../core/address.ts";
import { newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import type { Origin, Target } from "../../core/generated/feedback-log.ts";
import { quoteOf } from "../../core/quote.ts";
import type { Located } from "../../core/recent.ts";
import { atTime, type Selectors, withName } from "../../core/selectors.ts";
import { type Point, svgOf } from "../../core/shapes.ts";
import type { FrameHere } from "../../core/wire.ts";
import { alsoTyped, type PageText, type Part, readPage } from "./page-text.ts";
import { pictureBox } from "./picture-box.ts";
import { isMarkedPrivate } from "./private.ts";
import { drawn, partAt, pressed, thingsIn } from "./things.ts";

type TargetHere = Omit<Target, "state">;
type CssSelector = Extract<Selectors[number], { type: "CssSelector" }>;
interface Drawing {
  readonly points: readonly Point[];
  readonly isClosed: boolean;
}

const row = "tr, li, [role=row], [role=listitem], [role=option]";
export function rowAround(element: Element): Element {
  const known = element.closest(row);
  for (let at = element.parentElement; !known && at; at = at.parentElement) {
    if (
      [at.previousElementSibling, at.nextElementSibling].some(
        (one) => one?.localName === at.localName,
      )
    ) {
      return at;
    }
  }
  return known ?? element;
}
export const isInRow = (element: Element): boolean => element.closest(row) !== null;
const testId = "data-testid";
const countedId = /\d{3,}|^[:_]|^(?:radix|headlessui|react)/i;
export const mostLettersOfQuote = 200;
const lettersOfBeginning = 80;
const mostLettersOfName = 80;
const mostLettersOfSelection = 1000;

export const addressHere = (): string => withoutSecrets(location.href);
export const isHere = (address: string): boolean => pageAt(address) === pageAt(addressHere());
const here = () => ({ type: "SpecificResource", source: addressHere() }) as const;

export function describeActedOn(element: Element, point?: Point): Located {
  const text = readPage(alsoTyped);
  const drawing = point && isOnlySurface(element, text) && { points: [point], isClosed: false };
  const part = text.partOf(element);
  const exact = part && text.page.slice(part.start, part.end);
  const isShort = exact !== undefined && exact.length <= mostLettersOfName;
  const name = isShort ? undefined : nameOf(element, text);
  return {
    ...here(),
    selector: [
      placeOf(element, drawing || undefined),
      ...(isShort ? [{ type: "TextQuoteSelector" as const, exact }] : []),
      ...(name === undefined ? [] : [withName(`${kindOf(element)} "${name}"`)]),
    ],
  };
}
export function describe(element: Element, point: Point): TargetHere {
  const isSurface = isOnlySurface(element);
  const part = isSurface ? partAt(element, point) : undefined;
  return {
    ...here(),
    id: newIdAlsoOnPlainHttp(),
    selector: selectorsOf(element, isSurface ? { points: [point], isClosed: false } : undefined),
    ...(part && { "sf:covers": [pathThrough(part)] }),
  };
}
function pathThrough(element: Element): string {
  const root = element.getRootNode();
  return root instanceof ShadowRoot
    ? `${pathThrough(root.host)} >>> ${selectorOf(element)}`
    : selectorOf(element);
}
export function describeDrawing(drawing: Drawing, box: DOMRect, host: Element): TargetHere {
  const { thing, covers } = thingsIn(box, host);
  const [first, ...others] = covers.map(selectorOf);
  return {
    ...here(),
    id: newIdAlsoOnPlainHttp(),
    selector: selectorsOf(thing, drawing),
    ...(first !== undefined && { "sf:covers": [first, ...others] }),
  };
}
export function describeArrow(
  from: { readonly thing: Element; readonly point: Point },
  to: { readonly thing: Element; readonly point: Point },
): { target: TargetHere; about: Origin } {
  const at = ({ thing, point }: typeof from): Selectors =>
    selectorsOf(thing, { points: [point], isClosed: false });
  const target = { ...here(), id: newIdAlsoOnPlainHttp(), selector: at(to) };
  return {
    target,
    about: { ...here(), purpose: "linking", selector: at(from), "sf:at": target.id },
  };
}
export function describeWords(range: Range): TargetHere | undefined {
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
    id: newIdAlsoOnPlainHttp(),
    selector: isLong && holder ? selectorsOf(holder) : [quoteOf(text.page, part)],
  };
}

export const describeFrame = (element: Element): FrameHere => ({
  ...here(),
  selector: [{ type: "CssSelector", value: selectorOf(element) }],
});

function isOnlySurface(element: Element, text = readPage()): boolean {
  const part = text.partOf(element);
  const isLong = !part || part.end - part.start > mostLettersOfQuote;
  return (
    element.matches(drawn) ||
    element.shadowRoot !== null ||
    (isLong && element.childElementCount > 0 && nameOf(element, text) === undefined) ||
    element === document.documentElement
  );
}

const kindOf = ({ role, localName }: Element): string => role ?? localName;

function placeOf(element: Element, drawing?: Drawing): CssSelector {
  const shape = drawing && {
    type: "SvgSelector" as const,
    value: shapeOn(element, drawing),
  };
  const time =
    element instanceof HTMLVideoElement
      ? { ...atTime(element.currentTime), ...(shape && { refinedBy: shape }) }
      : undefined;
  const refinedBy = time ?? shape;
  return { type: "CssSelector", value: selectorOf(element), ...(refinedBy && { refinedBy }) };
}
function selectorsOf(element: Element, drawing?: Drawing): Selectors {
  const text = readPage();
  const place = placeOf(element, drawing);
  const quote = quoteFrom(element, text, place.value.includes(":nth-of-type("));
  const name = quote ? undefined : nameInRow(element, text);
  return [place, ...(quote ? [quote] : []), ...(name === undefined ? [] : [withName(name)])];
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
    const { children } = parentElement ?? (at.getRootNode() as Document | ShadowRoot);
    const same = [...children].filter((one) => one.localName === localName);
    const isNumbered = same.length > 1 || localName === "iframe";
    const nth = isNumbered ? `:nth-of-type(${same.indexOf(at) + 1})` : "";
    steps.unshift(`${CSS.escape(localName)}${nth}`);
  }
  return steps.join(" > ");
}

function nameOf(element: Element, text: PageText): string | undefined {
  if (isMarkedPrivate(element)) {
    return undefined;
  }
  const said = ["aria-label", "alt", "title", "placeholder"].map((one) =>
    element.getAttribute(one),
  );
  const isKey = element.matches("input:is([type=submit], [type=button], [type=reset])");
  const label = "labels" in element && (element.labels as NodeListOf<Element> | null)?.[0];
  return [
    wordsIn(element.ariaLabelledByElements ?? [], text),
    ...said,
    isKey ? element.getAttribute("value") : null,
    wordsIn(label ? [label] : [], text),
    picturesOn(element)
      .flatMap((one) => nameOf(one, text) ?? [])
      .join(" "),
  ]
    .map((one) => one?.trim().slice(0, mostLettersOfName))
    .find(Boolean);
}
export const picturesOn = (element: Element): readonly Element[] =>
  element.matches(pressed) ? [...element.querySelectorAll("img, svg")] : [];
const wordsIn = (elements: readonly Element[], { page, partOf }: PageText): string =>
  elements
    .flatMap((element) => partOf(element) ?? [])
    .map(({ start, end }) => page.slice(start, end))
    .join(" ");
export function nameInRow(element: Element, text: PageText): string | undefined {
  const name = nameOf(element, text);
  const row = rowAround(element);
  const part = row === element || text.partOf(element) ? undefined : text.partOf(row);
  const isShort = part && part.end - part.start <= mostLettersOfQuote;
  const words = isShort ? text.page.slice(part.start, part.end) : undefined;
  return name === undefined && words === undefined
    ? undefined
    : [kindOf(element), name && `"${name}"`, words && `in "${words}"`].filter(Boolean).join(" ");
}

function quoteFrom(element: Element, { page, partOf }: PageText, isNumbered: boolean) {
  const part = partOf(element);
  const isLong = part && part.end - part.start > mostLettersOfQuote;
  if (!part || (isLong && !isNumbered)) {
    return undefined;
  }
  const around = partOf(rowAround(element));
  const isRow = around && around.end - around.start <= 2 * mostLettersOfQuote;
  return isLong
    ? { ...quoteOf(page, beginningOf(page, part)), "sf:part": "beginning" as const }
    : quoteOf(page, part, isRow ? around : part);
}
const beginningOf = (page: string, { start }: Part): Part => ({
  start,
  end: Math.max(page.lastIndexOf(" ", start + lettersOfBeginning), start + 1),
});
