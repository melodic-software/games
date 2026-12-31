import { type Fit, isAlike, patternAlike } from "../../core/alike.ts";
import { readSelectors, type Selectors } from "../../core/selectors.ts";
import type { Point } from "../../core/shapes.ts";
import {
  describeWords,
  hasRow,
  isCalled,
  isHere,
  isNamedByPage,
  isOnlyPlaced,
  mostLettersOfQuote,
  partOfRow,
  picturesOn,
  selectorsFor,
} from "./describe.ts";
import { type PageText, readPage } from "./page-text.ts";
import { pictureBox } from "./picture-box.ts";

type Read = ReturnType<typeof readSelectors>;
type Quote = NonNullable<Read["quote"]>;
interface Found {
  readonly element: Element;
  // Why: what only its place or a part of what was stored leads to could be another thing by now.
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
function says(element: Element, quote: Quote, text: PageText, fit: Fit = "same"): boolean {
  const part = text.partOf(element);
  if (!part) {
    return false;
  }
  const { start, end } = part;
  const isWhole = end - start <= mostLettersOfQuote;
  if (fit === "alike") {
    const pattern = patternAlike(quote, "y");
    pattern.lastIndex = start;
    return pattern.test(text.page) && (!isWhole || end === pattern.lastIndex);
  }
  const { prefix = "", exact, suffix = "" } = quote;
  return (
    text.page.slice(start - prefix.length, start + exact.length + suffix.length) ===
      prefix + exact + suffix &&
    (!isWhole || end === start + exact.length)
  );
}

function elementSaying(quote: Quote, path: string, text: PageText, fit?: Fit): Element | undefined {
  const part = text.find(quote, fit);
  const range = part && text.rangeOf(part);
  const tag = lastTag(path);
  let element = range ? elementAround(range.startContainer) : null;
  while (element && !(says(element, quote, text, fit) && (!tag || element.localName === tag))) {
    element = elementAround(element);
  }
  return element ?? undefined;
}

function findWords({ quote, isAmbiguous }: Read, text: PageText): Found | undefined {
  const part = quote && text.find(quote);
  const range = part && text.rangeOf(part);
  const element = range?.startContainer.parentElement;
  return range && element ? { element, range, isSure: !isAmbiguous } : undefined;
}

function elementNamed(name: string, path: string, text: PageText, fit?: Fit): Element | undefined {
  const [only, ...others] = allAt(lastTag(path) ?? path).filter((one) =>
    isCalled(name, one, text, fit),
  );
  return others.length === 0 ? only : undefined;
}
const elsewhere = ({ path = "", quote, name = "" }: Read, text: PageText, fit?: Fit) =>
  quote ? elementSaying(quote, path, text, fit) : elementNamed(name, path, text, fit);
function fits(element: Element, { quote, name }: Read, text: () => PageText, fit?: Fit): boolean {
  return quote
    ? says(element, quote, text(), fit)
    : name === undefined || isCalled(name, element, text(), fit);
}
// Why: another thing can get the words of this one, but hardly those of its whole row.
const tellsRow = ({ quote, name = "" }: Read): boolean =>
  quote ? (quote.prefix ?? quote.suffix) !== undefined : hasRow(name);

// Why: only its numbers differ, as those of a score do.
function counted(said: Read, read: () => PageText, named?: Element): Element | undefined {
  if (named && fits(named, said, read, "alike")) {
    return named;
  }
  return said.isUniqueWithoutNumbers ? elsewhere(said, read(), "alike") : undefined;
}

function findElement(said: Read, read: () => PageText): Found | undefined {
  const { path = "", quote, name, isAmbiguous } = said;
  const all = allAt(path);
  const [only] = all.length === 1 ? all : [];
  const named = isNamedByPage(path, only) ? only : undefined;
  if (!quote && name === undefined) {
    return only && { element: only, isSure: !isOnlyPlaced(path, only) };
  }
  // Why: what is the only one now can be the one that is left of several.
  const other = elsewhere(said, read());
  if (only && fits(only, said, read)) {
    return { element: only, isSure: named !== undefined || (other !== undefined && !isAmbiguous) };
  }
  const same = counted(said, read, named);
  if (same) {
    return { element: same, isSure: true };
  }
  // Why: a name of the page and the words of a thing can lead to two things, and one of them is wrong.
  const isTorn = isNamedByPage(path, undefined) && only !== undefined && !tellsRow(said);
  if (other) {
    return { element: other, isSure: !isAmbiguous && !isTorn };
  }
  return named && { element: named, isSure: false };
}

const search = (said: Read, read: () => PageText): Found | undefined =>
  said.path === undefined ? findWords(said, read()) : findElement(said, read);
// Why: who describes something now means what stands there, whatever else is like it.
function meantBy(said: Read, read: () => PageText): Found | undefined {
  if (said.path === undefined) {
    return findWords(said, read());
  }
  const [element, ...others] = allAt(said.path).filter((one) => fits(one, said, read));
  return element && others.length === 0 ? { element, isSure: true } : undefined;
}

type Sign = readonly (string | null | undefined)[];
interface Known {
  readonly found: Found;
  readonly isNamed: boolean;
  // Why: it is read for each picture, so it is only what was stored and does not grow with the page.
  readonly signNow: () => Sign;
  readonly sign: Sign;
}
// Why: a list can use the same picture or key for something else, and then only its attributes change.
const attributesThatSay = ["aria-label", "alt", "title", "placeholder", "src", "value"];
const mostLettersOfSign = 1000;
function changeOf(one: Sign, other: Sign): "none" | "numbers" | "words" {
  const isEach = (isFit: (was: Sign[number], now: Sign[number]) => boolean): boolean =>
    one.length === other.length && one.every((was, at) => isFit(was, other[at]));
  if (isEach(Object.is)) {
    return "none";
  }
  const isCounted = isEach(
    (was, now) =>
      was === now || (typeof was === "string" && typeof now === "string" && isAlike(was, now)),
  );
  return isCounted ? "numbers" : "words";
}
// Why: who writes a number anew often gives its element a new text.
function wordsOf(node: Text): () => string | null {
  const { parentNode: holder } = node;
  const isAlone = holder?.childNodes.length === 1;
  return () => {
    if (node.isConnected) {
      return node.data;
    }
    const isStill = isAlone && holder.isConnected && holder.childNodes.length === 1;
    return isStill && holder.firstChild instanceof Text ? holder.firstChild.data : null;
  };
}

function signOf({ element, range }: Found, said: Read, text: PageText): () => Sign {
  const { quote, name = "" } = said;
  const own = quote && (range ? text.partIn(range) : text.partOf(element));
  const part = own
    ? {
        start: own.start - (quote.prefix ?? "").length,
        end: own.start + quote.exact.length + (quote.suffix ?? "").length,
      }
    : hasRow(name) && partOfRow(element, text);
  const nodes = part ? text.nodesIn(part) : [];
  // Why: words that were selected are only in their own text.
  const read = nodes.map((node) =>
    range ? () => (node.isConnected ? node.data : null) : wordsOf(node),
  );
  // Why: words can be added to a thing, and then none of those that were there has changed.
  const short = [element, element.shadowRoot].filter(
    (one) => (one?.textContent ?? "").length <= mostLettersOfSign,
  );
  const saying = [element, ...picturesOn(element)];
  return () => [
    ...read.map((words) => words()),
    ...short.map((one) => one?.textContent),
    ...saying.flatMap((one) => attributesThatSay.map((attribute) => one.getAttribute(attribute))),
  ];
}

function trustIn(there: Known, said: Read): "sure" | "until searched" | "none" {
  const change = changeOf(there.sign, there.signNow());
  if (change === "none" || (change === "numbers" && there.isNamed)) {
    return "sure";
  }
  return change === "numbers" && said.isUniqueWithoutNumbers ? "until searched" : "none";
}
const asUnsure = (found: Found | undefined): Found | undefined =>
  found && { ...found, isSure: false };

// Why: on a long page that changes all the time, looking for things may take a tenth of the time.
const restPerSearch = 9;

/**
 * Finds marks again. There is one in a document, and it remembers what was marked there. The page is
 * read only when a mark has to be searched and the page has changed.
 */
export function openFinder(findOwn: FindOwn = () => undefined) {
  const known = new Map<string, Known>();
  // Why: what is not sure is searched again after each change, because more of the page can have come.
  const unsure = new Map<string, Found | undefined>();
  let text: PageText | undefined;
  let isStale = false;
  let mayReadAt = 0;
  let isBehind = false;
  const read = (): PageText => {
    text ??= readPage();
    return text;
  };
  function forgetWords(): void {
    text = undefined;
    unsure.clear();
    isStale = false;
  }

  function remember(selectors: Selectors, found: Found): void {
    const said = readSelectors(selectors);
    const signNow = signOf(found, said, read());
    const isNamed = said.path !== undefined && isNamedByPage(said.path, found.element);
    const sign = signNow();
    known.set(JSON.stringify(selectors), { found, isNamed, signNow, sign });
  }
  function searchNow(
    selectors: Selectors,
    said: Read,
    there: Found | undefined,
  ): Found | undefined {
    const began = performance.now();
    if (isStale) {
      forgetWords();
      mayReadAt = began;
    }
    const found = search(said, read);
    // Why: when a thing says something else and another one says what it said, one of them only got new words.
    const isTorn = there !== undefined && found?.element !== there.element && !tellsRow(said);
    const isSure = found?.isSure === true && !isTorn;
    if (isSure) {
      remember(selectors, found);
    }
    const now = performance.now();
    mayReadAt = Math.max(mayReadAt, now) + restPerSearch * (now - began);
    // Why: a list can use the same element for another row, and a clock can tick in the same one.
    return isSure || !there ? found : asUnsure(there);
  }
  function mayReadNow(): boolean {
    const mustWait = isStale && performance.now() < mayReadAt;
    isBehind ||= mustWait;
    return !mustWait;
  }
  function stillThere(key: string): Known | undefined {
    const before = known.get(key);
    return before?.found.element.isConnected ? before : undefined;
  }
  // Why: undefined says that nothing sure was found, or that it is not yet time to search.
  function searchIfNew(key: string, selectors: Selectors, said: Read): Found | undefined {
    if (!mayReadNow() || (!isStale && unsure.has(key))) {
      return undefined;
    }
    const found = searchNow(selectors, said, stillThere(key)?.found);
    if (found?.isSure) {
      return found;
    }
    unsure.set(key, found);
    return undefined;
  }
  function find(selectors: Selectors, said: Read): Found | undefined {
    const key = JSON.stringify(selectors);
    const there = stillThere(key);
    const trust = there ? trustIn(there, said) : "none";
    if (trust === "sure") {
      return there?.found;
    }
    const found = searchIfNew(key, selectors, said);
    if (found) {
      return found;
    }
    return unsure.get(key) ?? (trust === "none" ? asUnsure(there?.found) : there?.found);
  }
  function learn(selectors: Selectors, found: Found): void {
    remember(selectors, { ...found, isSure: true });
  }
  return {
    forgetWords,
    // Why: unlike forgetting at once, this lets a search wait on a long page that changes all the time.
    pageChanged(): void {
      isStale = true;
    },
    // Why: when the page rests again, nothing else would tell that a search is still to be done.
    waits(): number | undefined {
      const wait = isBehind ? Math.max(0, mayReadAt - performance.now()) : undefined;
      isBehind = false;
      return wait;
    },
    // Why: what was marked just now is what stands there, whatever else is like it.
    learn(selectors: Selectors | undefined): void {
      const found = selectors && meantBy(readSelectors(selectors), read);
      if (found) {
        learn(selectors, found);
      }
    },
    // Why: an agent names what stands there now, and only the page can say how to find that again.
    describe(selectors: Selectors): Selectors | undefined {
      const found = meantBy(readSelectors(selectors), read);
      const described = found?.range
        ? describeWords(found.range, read())?.selector
        : found && selectorsFor(found.element, undefined, read());
      if (found && described) {
        learn(described, found);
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
