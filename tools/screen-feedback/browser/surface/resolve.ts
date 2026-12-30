import { readSelectors, type Selectors } from "../../core/selectors.ts";
import type { Point } from "../../core/shapes.ts";
import { isHere, isInRow, mostLettersOfQuote, nameInRow, rowAround } from "./describe.ts";
import { type PageText, readPage } from "./page-text.ts";
import { pictureBox } from "./picture-box.ts";

type Read = ReturnType<typeof readSelectors>;
type Quote = NonNullable<Read["quote"]>;
interface Found {
  readonly element: Element;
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
}

const ownName = /^(?:#|\[data-testid=)[^ >]+$/;
const lastTag = (path: string): string | undefined =>
  /(?:^|> )([\w-]+)(?::nth-of-type\(\d+\))?$/.exec(path)?.[1];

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
  let element = range?.startContainer.parentElement ?? null;
  while (element && !(says(element, quote, text) && (!tag || element.localName === tag))) {
    element = element.parentElement;
  }
  return element ?? undefined;
}

function findWords(quote: Quote | undefined, text: PageText): Found | undefined {
  const part = quote && text.find(quote);
  const range = part && text.rangeOf(part);
  const element = range?.startContainer.parentElement;
  return range && element ? { element, range } : undefined;
}

function elementNamed(name: string, path: string, text: PageText): Element | undefined {
  const all = [...document.querySelectorAll(lastTag(path) ?? path)];
  const [only, ...others] = all.filter((one) => nameInRow(one, text) === name);
  return others.length === 0 ? only : undefined;
}

// Why: rather nothing than something else. What stands at the old path can be another thing by now.
function findElement({ path = "", quote, name }: Read, read: () => PageText): Element | undefined {
  const all = [...document.querySelectorAll(path)];
  const [only] = all.length === 1 ? all : [];
  // Why: in a list an id can belong to the place, and after sorting something else has it.
  if (only && ownName.test(path) && !isInRow(only)) {
    return only;
  }
  if (quote) {
    return only && says(only, quote, read()) ? only : elementSaying(quote, path, read());
  }
  if (name !== undefined) {
    return only && nameInRow(only, read()) === name ? only : elementNamed(name, path, read());
  }
  return only;
}

function search(said: Read, read: () => PageText): Found | undefined {
  if (said.path === undefined) {
    return findWords(said.quote, read());
  }
  const element = findElement(said, read);
  return element && { element };
}

interface Known {
  readonly found: Found;
  readonly around: Element;
  readonly text: string | null;
}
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

/** Finds marks again. The page is read only when a mark has to be searched and its words are new. */
export function openFinder() {
  const known = new WeakMap<Selectors, Known>();
  let text: PageText | undefined;
  const read = (): PageText => {
    text ??= readPage();
    return text;
  };

  function find(selectors: Selectors, said: Read): Found | undefined {
    const before = known.get(selectors);
    if (before?.found.element.isConnected && before.text === before.around.textContent) {
      return before.found;
    }
    const found = search(said, read);
    if (found) {
      const around = aroundOf(found, said.quote, read());
      known.set(selectors, { found, around, text: around.textContent });
    }
    return found;
  }
  return {
    forgetWords(): void {
      text = undefined;
    },
    // Why: undefined says that it is not in this document, or gone.
    place(source: string, selectors: Selectors | undefined): Place | undefined {
      if (!selectors || !isHere(source)) {
        return undefined;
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
