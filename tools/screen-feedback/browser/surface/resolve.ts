import { readSelectors, type Selectors } from "../../core/selectors.ts";
import type { Point } from "../../core/shapes.ts";
import {
  describeWords,
  isHere,
  isInRow,
  mostLettersOfQuote,
  nameInRow,
  picturesOn,
  rowAround,
  selectorsFor,
} from "./describe.ts";
import { type PageText, readPage } from "./page-text.ts";
import { pictureBox } from "./picture-box.ts";

type Read = ReturnType<typeof readSelectors>;
type Quote = NonNullable<Read["quote"]>;
interface Found {
  readonly element: Element;
  // Why: when only its place says that it is this one, another thing could stand there by now.
  readonly isSure: boolean;
  // Why: words can be a part of an element.
  readonly range?: Range;
}
/** A thing that is on the page now. */
export interface Place extends Found {
  /** What it takes in the window. Empty while it is not shown. */
  readonly boxes: readonly DOMRect[];
  /** What was drawn on it, where it is now. */
  readonly drawing?: { readonly points: readonly Point[]; readonly isClosed: boolean };
  /** The time in a film that the mark is about. */
  readonly seconds?: number;
  /** It belongs to the tool, not to the page, and this brings it into view. */
  readonly bringIntoView?: () => void;
}
/** Finds what the tool shows itself, such as a callout. Undefined: it is something of the page. */
export type FindOwn = (source: string, selectors: Selectors) => Place | undefined;

const ownName = /^(?:#|\[data-testid=)[^ >]+$/;
// Why: such a path names a place, where another thing can stand later. An agent has more ways to write one.
const byPosition = /:(?:nth|first|last|only)-/;
// Why: an agent can write a selector that is none.
function allAt(path: string): Element[] {
  try {
    return [...document.querySelectorAll(path)];
  } catch {
    return [];
  }
}
const lastTag = (path: string): string | undefined =>
  /(?:^|> )([\w-]+)(?::nth-of-type\(\d+\))?$/.exec(path)?.[1];

// Why: words in a web component have the element around it as their next one outside.
const elementAround = (node: Node): Element | null => {
  const root = node.getRootNode();
  return node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};
function says(element: Element, { prefix = "", exact, suffix = "" }: Quote, text: PageText) {
  const part = text.partOf(element);
  if (!part) {
    return false;
  }
  const { start, end } = part;
  const isWhole = end - start <= mostLettersOfQuote;
  return (
    text.page.slice(start - prefix.length, start + exact.length + suffix.length) ===
      prefix + exact + suffix &&
    (!isWhole || end === start + exact.length)
  );
}

function elementSaying(quote: Quote, path: string, text: PageText): Element | undefined {
  const part = text.find(quote);
  const range = part && text.rangeOf(part);
  const tag = lastTag(path);
  let element = range ? elementAround(range.startContainer) : null;
  while (element && !(says(element, quote, text) && (!tag || element.localName === tag))) {
    element = elementAround(element);
  }
  return element ?? undefined;
}

function findWords(quote: Quote | undefined, text: PageText): Found | undefined {
  const part = quote && text.find(quote);
  const range = part && text.rangeOf(part);
  const element = range?.startContainer.parentElement;
  return range && element ? { element, range, isSure: true } : undefined;
}

function elementNamed(name: string, path: string, text: PageText): Element | undefined {
  const all = allAt(lastTag(path) ?? path);
  const [only, ...others] = all.filter((one) => nameInRow(one, text) === name);
  return others.length === 0 ? only : undefined;
}

// Why: rather nothing than something else. What stands at the old path can be another thing by now.
function findElement({ path = "", quote, name }: Read, read: () => PageText): Found | undefined {
  const all = allAt(path);
  const [only] = all.length === 1 ? all : [];
  const found = (element: Element | undefined, isSure: boolean): Found | undefined =>
    element && { element, isSure };
  // Why: in a list an id can belong to the place, and after sorting something else has it.
  if (only && ownName.test(path) && !isInRow(only)) {
    return found(only, true);
  }
  if (quote) {
    return only && says(only, quote, read())
      ? found(only, read().find(quote) !== undefined)
      : found(elementSaying(quote, path, read()), true);
  }
  if (name !== undefined) {
    const named = elementNamed(name, path, read());
    return only && nameInRow(only, read()) === name
      ? found(only, named === only)
      : found(named, true);
  }
  return found(only, !byPosition.test(path) && !(only && isInRow(only)));
}

const search = (said: Read, read: () => PageText): Found | undefined =>
  said.path === undefined ? findWords(said.quote, read()) : findElement(said, read);

interface Known {
  readonly found: Found;
  readonly around: Element;
  readonly said: string;
}
// Why: a list can use the same picture or key for something else, and then only its attributes change.
const attributesThatSay = ["aria-label", "alt", "title", "placeholder", "src", "value"];
const saidBy = ({ element }: Found, around: Element): string =>
  JSON.stringify([
    around.textContent,
    element.shadowRoot?.textContent,
    ...[element, ...picturesOn(element)].flatMap((one) =>
      attributesThatSay.map((name) => one.getAttribute(name)),
    ),
  ]);
function aroundOf({ element, range }: Found, quote: Quote | undefined, text: PageText): Element {
  const own = quote && (range ? text.partIn(range) : text.partOf(element));
  let around = rowAround(element);
  if (own) {
    const start = own.start - (quote.prefix ?? "").length;
    const end = own.start + quote.exact.length + (quote.suffix ?? "").length;
    for (let at = text.partOf(around); at && (at.start > start || at.end < end); ) {
      around = around.parentElement ?? around;
      at = around.parentElement ? text.partOf(around) : undefined;
    }
  }
  return around;
}

/**
 * Finds marks again. There is one in a document, and it remembers what was marked there. The page is
 * read only when a mark has to be searched and its words are new.
 */
export function openFinder(findOwn: FindOwn = () => undefined) {
  const known = new Map<string, Known>();
  let text: PageText | undefined;
  const read = (): PageText => {
    text ??= readPage();
    return text;
  };

  function remember(selectors: Selectors, found: Found): void {
    const around = aroundOf(found, readSelectors(selectors).quote, read());
    known.set(JSON.stringify(selectors), { found, around, said: saidBy(found, around) });
  }
  function find(selectors: Selectors, said: Read): Found | undefined {
    const before = known.get(JSON.stringify(selectors));
    const isThere = before?.found.element.isConnected ?? false;
    if (before && isThere && before.said === saidBy(before.found, before.around)) {
      return before.found;
    }
    const found = search(said, read);
    if (found) {
      remember(selectors, found);
      return found;
    }
    // Why: a list can use the same element for another row, and a clock can tick in the same one.
    return before && isThere ? { ...before.found, isSure: false } : undefined;
  }
  return {
    forgetWords(): void {
      text = undefined;
    },
    // Why: what was marked just now is what stands there, whatever else is like it.
    learn(selectors: Selectors | undefined): void {
      const found = selectors && search(readSelectors(selectors), read);
      if (found) {
        remember(selectors, { ...found, isSure: true });
      }
    },
    // Why: an agent names what stands there now, and only the page can say how to find that again.
    describe(selectors: Selectors): Selectors | undefined {
      const found = search(readSelectors(selectors), read);
      const described = found?.range
        ? describeWords(found.range, read())?.selector
        : found && selectorsFor(found.element, undefined, read());
      if (found && described) {
        remember(described, { ...found, isSure: true });
      }
      return described;
    },
    // Why: undefined says that it is not in this document, or gone.
    place(source: string, selectors: Selectors | undefined): Place | undefined {
      const own = selectors && findOwn(source, selectors);
      if (own || !selectors || !isHere(source)) {
        return own;
      }
      const said = readSelectors(selectors);
      const found = find(selectors, said);
      if (!found) {
        return undefined;
      }
      const { element, range } = found;
      const { seconds, shape } = said;
      const isShown = element.checkVisibility({ visibilityProperty: true });
      const boxes = range ? [...range.getClientRects()] : [element.getBoundingClientRect()];
      return {
        ...found,
        boxes: isShown ? boxes.filter(({ width, height }) => width > 0 && height > 0) : [],
        ...(shape && { drawing: drawnOn(element, shape) }),
        ...(seconds !== undefined && { seconds }),
      };
    },
  };
}
export type Finder = ReturnType<typeof openFinder>;

// Why: a share of the element holds when the element has another size, and pixels do not.
function drawnOn(
  element: Element,
  { points, isClosed, size }: NonNullable<Read["shape"]>,
): NonNullable<Place["drawing"]> {
  const box = pictureBox(element);
  const [across, down] = [box.width / (size.width || 1), box.height / (size.height || 1)];
  return {
    points: points.map(({ x, y }) => ({ x: box.x + x * across, y: box.y + y * down })),
    isClosed,
  };
}
