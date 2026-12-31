import { pageAt, withoutSecrets } from "../../core/address.ts";
import { type Fit, hasNumber, isAlike } from "../../core/alike.ts";
import { newId } from "../../core/annotation.ts";
import type { Origin, Target, TextQuoteSelector } from "../../core/generated/feedback-log.ts";
import { quoteOf } from "../../core/quote.ts";
import { atTime, type Selectors, withName } from "../../core/selectors.ts";
import { type Point, svgOf } from "../../core/shapes.ts";
import type { FrameHere } from "../../core/wire.ts";
import { type PageText, type Part, readPage } from "./page-text.ts";
import { pictureBox } from "./picture-box.ts";
import { drawn, partAt, pressed, thingsIn } from "./things.ts";

type TargetHere = Omit<Target, "state">;
interface Drawing {
  readonly points: readonly Point[];
  readonly isClosed: boolean;
}

const row = "tr, li, [role=row], [role=listitem], [role=option]";
// Why: the same words can stand in every row, so a row says which of them are meant.
function rowAround(element: Element): Element {
  const known = element.closest(row);
  for (let at = element.parentElement; !known && at; at = at.parentElement) {
    // Why: many lists are only things of the same kind side by side.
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
/** The page itself gives it a name. In a list that can belong to the place, not to the thing. */
export const isNamedByPage = (path: string, element: Element | undefined): boolean =>
  ownNameAlone.test(path) && !(element && isInRow(element));
/** Only its place says which one it is. */
export const isOnlyPlaced = (path: string, element: Element): boolean =>
  // Why: an agent has more ways than the tool to name a place.
  /:(?:nth|first|last|only)-/.test(path) || isInRow(element);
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
export function describe(element: Element, point: Point): TargetHere {
  const isSurface = isOnlySurface(element);
  const part = isSurface ? partAt(element, point) : undefined;
  return {
    ...here(),
    id: newId(),
    selector: selectorsOf(element, isSurface ? { points: [point], isClosed: false } : undefined),
    ...(part && { "sf:covers": [pathThrough(part)] }),
  };
}
// Why: no selector leads into a web component, so the path begins anew behind this sign.
function pathThrough(element: Element): string {
  const root = element.getRootNode();
  return root instanceof ShadowRoot
    ? `${pathThrough(root.host)} >>> ${selectorOf(element)}`
    : selectorOf(element);
}
/** Something drawn on the page, with what lies in it. */
export function describeDrawing(drawing: Drawing, box: DOMRect, host: Element): TargetHere {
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
): { target: TargetHere; about: Origin } {
  const at = ({ thing, point }: typeof from): Selectors =>
    selectorsOf(thing, { points: [point], isClosed: false });
  const target = { ...here(), id: newId(), selector: at(to) };
  return {
    target,
    about: { ...here(), purpose: "linking", selector: at(from), "sf:at": target.id },
  };
}
/** Undefined: there are no words in it that may be read. */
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
    id: newId(),
    selector: isLong && holder ? selectorsOf(holder) : [marked(quoteOf(text.page, part), text)],
  };
}

/** Says which of its frames a page means. The address of what stands in it can be the same in two of them. */
export const describeFrame = (element: Element): FrameHere => ({
  ...here(),
  selector: [{ type: "CssSelector", value: selectorOf(element) }],
});
export const elementAt = (selector: string): Element | null => document.querySelector(selector);

function isOnlySurface(element: Element): boolean {
  const text = readPage();
  const part = text.partOf(element);
  const isLong = !part || part.end - part.start > mostLettersOfQuote;
  return (
    element.matches(drawn) ||
    // Why: the page cannot name what is in it, so the place says which part is meant.
    element.shadowRoot !== null ||
    (isLong && element.childElementCount > 0 && nameOf(element, text) === undefined) ||
    element === document.documentElement
  );
}

function selectorsOf(element: Element, drawing?: Drawing): Selectors {
  const shape = drawing && {
    type: "SvgSelector" as const,
    value: shapeOn(element, drawing),
  };
  const time =
    element instanceof HTMLVideoElement
      ? { ...atTime(element.currentTime), ...(shape && { refinedBy: shape }) }
      : undefined;
  return selectorsFor(element, time ?? shape);
}
type Refined = Extract<Selectors[number], { type: "CssSelector" }>["refinedBy"];
/** The whole of an element. For a film that is the one at any time. */
export function selectorsFor(
  element: Element,
  refinedBy?: Refined,
  text: PageText = readPage(),
): Selectors {
  const path = selectorOf(element);
  const quote = quoteFrom(element, text, path);
  const name = quote ? undefined : nameFrom(element, text, path);
  const mayCount =
    !isNamedByPage(path, element) && (isInRow(element) || rowAround(element) !== element);
  const isQuoteUnique = (one: TextQuoteSelector): boolean =>
    mayCount && hasNumber(textOf(one)) && text.find(one, "alike") !== undefined;
  const isNameUnique = (one: string): boolean =>
    mayCount && hasNumber(one) && isCalledAlone(one, element, text, "alike");
  return [
    { type: "CssSelector", value: path, ...(refinedBy && { refinedBy }) },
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
    // Why: a frame that is added later must not change what the one before it is called.
    const isNumbered = same.length > 1 || localName === "iframe";
    const nth = isNumbered ? `:nth-of-type(${same.indexOf(at) + 1})` : "";
    steps.unshift(`${CSS.escape(localName)}${nth}`);
  }
  return steps.join(" > ");
}

function nameOf(element: Element, text: PageText): string | undefined {
  if (element.closest("[data-private]")) {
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
/** The signs on something that is pressed. */
export const picturesOn = (element: Element): readonly Element[] =>
  element.matches(pressed) ? [...element.querySelectorAll("img, svg")] : [];
const wordsIn = (elements: readonly Element[], { page, partOf }: PageText): string =>
  elements
    .flatMap((element) => partOf(element) ?? [])
    .map(({ start, end }) => page.slice(start, end))
    .join(" ");
const isLongPart = ({ start, end }: Part): boolean => end - start > mostLettersOfQuote;
/** The words of its row that tell a thing without words from those like it in other rows. */
export function partOfRow(element: Element, text: PageText): Part | undefined {
  const row = rowAround(element);
  const part = row === element || text.partOf(element) ? undefined : text.partOf(row);
  return part && isLongPart(part) ? beginningOf(text.page, part) : part;
}
const between = ' in "';
/** Whether a name says more than what the thing itself is called. */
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
/** Whether a thing without words is still what it was called. */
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

// Why: more words of a row than are needed would make the thing unsure when one of them changes.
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

// Why: only the beginning of a long text is quoted. It says which of several things is meant.
function quoteFrom(element: Element, { page, partOf }: PageText, path: string) {
  const part = partOf(element);
  const isLong = part && isLongPart(part);
  if (!part || (isLong && !path.includes(":nth-of-type("))) {
    return undefined;
  }
  const alone = quoteOf(page, part);
  // Why: what stands around it can change, and says nothing more about a thing that is known by itself.
  if (isNamedByPage(path, element) && alone.prefix === undefined && alone.suffix === undefined) {
    return alone;
  }
  const around = partOf(rowAround(element));
  const isRow = around && around.end - around.start <= 2 * mostLettersOfQuote;
  return isLong
    ? quoteOf(page, beginningOf(page, part))
    : quoteOf(page, part, isRow ? around : part);
}
const beginningOf = (page: string, { start }: Part): Part => ({
  start,
  end: Math.max(page.lastIndexOf(" ", start + lettersOfBeginning), start + 1),
});
