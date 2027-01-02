import { type Fit, hasNumber, isAlike } from "../../core/alike.ts";
import { newComment, newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import { hasMark } from "../../core/compose.ts";
import type { FrameHere } from "../../core/frames.ts";
import type {
  Comment,
  Origin,
  Target,
  TextQuoteSelector,
} from "../../core/generated/feedback-log.ts";
import { quoteOf } from "../../core/quote.ts";
import type { Located } from "../../core/recent.ts";
import { atTime, type Selectors, withName } from "../../core/selectors.ts";
import { type Drawing, type Point, svgOf } from "../../core/shapes.ts";
import { pageAt, withoutSecrets } from "../../core/url.ts";
import { alsoTyped, type PageText, type Part, readPage } from "./page-text.ts";
import { isMarkedPrivate } from "./private.ts";
import { drawn, partAt, pressed, rectAround, seenBoxOf, thingsIn } from "./things.ts";

type TargetHere = Omit<Target, "state">;
type CssSelector = Extract<Selectors[number], { type: "CssSelector" }>;
type Refined = CssSelector["refinedBy"];

const row = "tr, li, [role=row], [role=listitem], [role=option]";
function rowAround(element: Element): Element {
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
const isInRow = (element: Element): boolean => element.closest(row) !== null;
const ownNameAlone = /^(?:#|\[data-testid=)[^ >]+$/;
export const isNamedByPage = (path: string, element: Element | undefined): boolean =>
  ownNameAlone.test(path) && !(element && isInRow(element));
export const isOnlyPlaced = (path: string, element: Element): boolean =>
  /:(?:nth|first|last|only)-/.test(path) || isInRow(element);
const testId = "data-testid";
const countedId = /\d{3,}|^[:_]|^(?:radix|headlessui|react)/i;
export const mostLettersOfQuote = 200;
const lettersOfBeginning = 80;
const mostLettersOfName = 80;
const mostLettersOfSelection = 1000;

export const urlHere = (): string => withoutSecrets(location.href);
export const isHere = (url: string): boolean => pageAt(url) === pageAt(urlHere());
export const hasPlaceHere = ({
  comment,
  page,
}: {
  readonly comment: Comment;
  readonly page: string;
}): boolean => hasMark(comment) && isHere(page);
export const commentOnPage = (source = urlHere()): Comment =>
  newComment({ type: "SpecificResource", id: newIdAlsoOnPlainHttp(), source });
const here = () => ({ type: "SpecificResource", source: urlHere() }) as const;

export function describeActedOn(element: Element, point?: Point): Located {
  const text = readPage({ leavesOut: alsoTyped });
  const isSurface = point !== undefined && isOnlySurface(element, text);
  const drawing = isSurface ? ({ kind: "point", points: [point] } as const) : undefined;
  const part = text.partOf(element);
  const exact = part && text.page.slice(part.start, part.end);
  const isShort = exact !== undefined && exact.length <= mostLettersOfName;
  const name = isShort ? undefined : nameOf(element, text);
  const place = placeOf(element, refinedOn(element, drawing));
  return {
    ...here(),
    selector: [
      { ...place, value: pathThrough(element) },
      ...(isShort ? [{ type: "TextQuoteSelector" as const, exact }] : []),
      ...(name === undefined ? [] : [withName(kindOf(element, text))]),
    ],
  };
}
export function describe(element: Element, point: Point): TargetHere {
  const isSurface = isOnlySurface(element);
  const part = isSurface ? partAt(element, point) : undefined;
  return {
    ...here(),
    id: newIdAlsoOnPlainHttp(),
    selector: selectorsOf(element, isSurface ? { kind: "point", points: [point] } : undefined),
    ...(part && {
      "sf:covers": [{ selector: [{ type: "CssSelector", value: pathThrough(part) }] }],
    }),
  };
}
function pathThrough(element: Element): string {
  const root = element.getRootNode();
  return root instanceof ShadowRoot
    ? `${pathThrough(root.host)} >>> ${selectorOf(element)}`
    : selectorOf(element);
}
export function describeDrawing(drawing: Drawing, host: Element): TargetHere {
  const { thing, covers } = thingsIn(rectAround(drawing.points), host);
  const [first, ...others] = covers.map((one) => ({ selector: selectorsOf(one, drawing) }));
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
    selectorsOf(thing, { kind: "point", points: [point] });
  const target = { ...here(), id: newIdAlsoOnPlainHttp(), selector: at(to) };
  return {
    target,
    about: { ...here(), purpose: "linking", selector: at(from), "sf:target": target.id },
  };
}
export function describeWords(range: Range, text: PageText = readPage()): TargetHere | undefined {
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
    selector: isLong && holder ? selectorsOf(holder) : [marked(quoteOf(text.page, part), text)],
  };
}

export function describeFrame(element: Element): FrameHere {
  const text = readPage();
  const hasName = nameOf(element, text) !== undefined;
  return {
    ...here(),
    selector: [
      { type: "CssSelector", value: selectorOf(element) },
      ...(hasName ? [withName(kindOf(element, text))] : []),
    ],
  };
}
export const elementAt = (selector: string): Element | null => document.querySelector(selector);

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

function refinedOn(element: Element, drawing?: Drawing): Refined {
  const shape = drawing && { type: "SvgSelector" as const, value: shapeOn(element, drawing) };
  const time =
    element instanceof HTMLVideoElement
      ? { ...atTime(element.currentTime), ...(shape && { refinedBy: shape }) }
      : undefined;
  return time ?? shape;
}
const placeOf = (element: Element, refinedBy?: Refined): CssSelector => ({
  type: "CssSelector",
  value: selectorOf(element),
  ...(refinedBy && { refinedBy }),
});
const selectorsOf = (element: Element, drawing?: Drawing): Selectors =>
  selectorsFor(element, refinedOn(element, drawing));
export function selectorsFor(
  element: Element,
  refinedBy?: Refined,
  text: PageText = readPage(),
): Selectors {
  const place = placeOf(element, refinedBy);
  const path = place.value;
  const quote = quoteFrom(element, text, path);
  const name = quote ? undefined : nameFrom(element, text, path);
  const mayCount =
    !isNamedByPage(path, element) && (isInRow(element) || rowAround(element) !== element);
  const isQuoteUnique = (one: TextQuoteSelector): boolean =>
    mayCount && hasNumber(textOf(one)) && text.find(one, "alike") !== undefined;
  const isNameUnique = (one: string): boolean =>
    mayCount && hasNumber(one) && isCalledAlone(one, element, text, "alike");
  return [
    place,
    ...(quote
      ? [{ ...marked(quote, text), ...(isQuoteUnique(quote) && uniqueWithoutNumbers) }]
      : []),
    ...(name === undefined
      ? []
      : [
          {
            ...withName(name),
            ...(!isCalledAlone(name, element, text) && ambiguous),
            ...(isNameUnique(name) && uniqueWithoutNumbers),
          },
        ]),
  ];
}
const textOf = ({ prefix = "", exact, suffix = "" }: TextQuoteSelector): string =>
  prefix + exact + suffix;
const ambiguous = { "sf:isAmbiguous": true } as const;
const uniqueWithoutNumbers = { "sf:isUniqueWithoutNumbers": true } as const;
const marked = (quote: TextQuoteSelector, text: PageText): TextQuoteSelector => ({
  ...quote,
  ...(!text.find(quote) && ambiguous),
});

function shapeOn(element: Element, { kind, points }: Drawing): string {
  const { x, y, width, height } = seenBoxOf(element);
  return svgOf({
    kind,
    points: points.map((point) => ({ x: point.x - x, y: point.y - y })),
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
    element.localName === "iframe" ? element.getAttribute("name") : null,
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
const isLongPart = ({ start, end }: Part): boolean => end - start > mostLettersOfQuote;
export function partOfRow(element: Element, text: PageText): Part | undefined {
  const row = rowAround(element);
  const part = row === element || text.partOf(element) ? undefined : text.partOf(row);
  return part && isLongPart(part) ? beginningOf(text.page, part) : part;
}
const between = ' in "';
export const hasRow = (name: string): boolean => name.includes(between);
function kindOf(element: Element, text: PageText): string {
  const name = nameOf(element, text);
  const kind = element.role ?? element.localName;
  return name === undefined ? kind : `${kind} "${name}"`;
}
function withRow(element: Element, text: PageText): string {
  const part = partOfRow(element, text);
  const kind = kindOf(element, text);
  return part ? `${kind}${between}${text.page.slice(part.start, part.end)}"` : kind;
}
export function isCalled(name: string, element: Element, text: PageText, fit: Fit = "same") {
  const called = (): string => (hasRow(name) ? withRow : kindOf)(element, text);
  return fit === "alike"
    ? isAlike(name, called())
    : name.startsWith(kindOf(element, text)) && name === called();
}
const isCalledAlone = (name: string, element: Element, text: PageText, fit?: Fit): boolean =>
  [...document.querySelectorAll(element.localName)].every(
    (one) => one === element || !isCalled(name, one, text, fit),
  );

function nameFrom(element: Element, text: PageText, path: string): string | undefined {
  const row = text.partOf(rowAround(element));
  const kind = kindOf(element, text);
  const own = nameOf(element, text) === undefined ? undefined : kind;
  const isAlone = isCalledAlone(kind, element, text);
  if (isAlone && (isNamedByPage(path, element) || !row || isLongPart(row))) {
    return own;
  }
  const isTold = row && (!isLongPart(row) || own !== undefined || isInRow(element));
  const name = isTold ? withRow(element, text) : kind;
  return hasRow(name) ? name : own;
}

function quoteFrom(element: Element, { page, partOf }: PageText, path: string) {
  const part = partOf(element);
  const isLong = part && isLongPart(part);
  if (!part || (isLong && !path.includes(":nth-of-type("))) {
    return undefined;
  }
  const alone = quoteOf(page, part);
  if (isNamedByPage(path, element) && alone.prefix === undefined && alone.suffix === undefined) {
    return alone;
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
