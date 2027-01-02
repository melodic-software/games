import { type Fit, isAlike, patternAlike } from "../../core/alike.ts";
import { drawnAround, drawnWithin, isAround } from "../../core/around.ts";
import type { Target } from "../../core/generated/feedback-log.ts";
import { type Moved, movedWith } from "../../core/moved-with.ts";
import { coveredBy, readSelectors, type Selectors, thingsOf } from "../../core/selectors.ts";
import { type Box, cornersOf, type Drawing, type Shape } from "../../core/shapes.ts";
import type { DrawnThing } from "../adapters/check-handed-over.ts";
import type { ObjectsHere } from "../adapters/hear-adapter.ts";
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
import { rectAround, seenBoxOf } from "./things.ts";

type Read = ReturnType<typeof readSelectors>;
type Quote = NonNullable<Read["quote"]>;
interface Found {
  readonly element: Element;
  readonly isSure: boolean;
  readonly range?: Range;
}
interface Part extends Found {
  readonly boxes: readonly DOMRect[];
  readonly shape?: Shape;
  readonly seconds?: number;
}
export interface Place {
  readonly isSure: boolean;
  readonly parts: readonly [Part, ...Part[]];
  readonly drawing?: Drawing;
  readonly bringIntoView?: () => void;
  readonly show?: () => Promise<void>;
}
export type FindOwn = (source: string, selectors: Selectors) => Place | undefined;
type Marked = Pick<Target, "source" | "selector" | "sf:covers">;

function allAt(path: string): Element[] {
  try {
    return [...document.querySelectorAll(path)];
  } catch {
    return [];
  }
}
const lastTag = (path: string): string | undefined =>
  /(?:^|> )([\w-]+)(?::nth-of-type\(\d+\))?$/.exec(path)?.[1];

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
const tellsRow = ({ quote, name = "" }: Read): boolean =>
  quote ? (quote.prefix ?? quote.suffix) !== undefined : hasRow(name);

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
  const other = elsewhere(said, read());
  if (only && fits(only, said, read)) {
    return { element: only, isSure: named !== undefined || (other !== undefined && !isAmbiguous) };
  }
  const same = counted(said, read, named);
  if (same) {
    return { element: same, isSure: true };
  }
  const isTorn = isNamedByPage(path, undefined) && only !== undefined && !tellsRow(said);
  if (other) {
    return { element: other, isSure: !isAmbiguous && !isTorn };
  }
  return named && { element: named, isSure: false };
}

const search = (said: Read, read: () => PageText): Found | undefined =>
  said.path === undefined ? findWords(said, read()) : findElement(said, read);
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
  readonly signNow: () => Sign;
  readonly sign: Sign;
}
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
  const read = nodes.map((node) =>
    range ? () => (node.isConnected ? node.data : null) : wordsOf(node),
  );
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

const restPerSearch = 9;

export function openFinder(findOwn: FindOwn, things: ObjectsHere) {
  const known = new Map<string, Known>();
  const unsure = new Map<string, Found | undefined>();
  let text: PageText | undefined;
  let allText: PageText | undefined;
  let isStale = false;
  let mayReadAt = 0;
  let isBehind = false;
  const read = (): PageText => {
    text ??= readPage();
    return text;
  };
  const readAll = (): PageText => {
    allText ??= readPage({ isSeenOnly: false });
    return allText;
  };
  function alsoUnseen(look: (from: () => PageText) => Found | undefined): Found | undefined {
    const seen = look(read);
    const unseen = seen?.isSure ? undefined : look(readAll);
    return unseen?.isSure ? unseen : seen;
  }
  function forgetWords(): void {
    text = undefined;
    allText = undefined;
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
    const found = alsoUnseen((from) => search(said, from));
    const isTorn = there !== undefined && found?.element !== there.element && !tellsRow(said);
    const isSure = found?.isSure === true && !isTorn;
    if (isSure) {
      remember(selectors, found);
    }
    const now = performance.now();
    mayReadAt = Math.max(mayReadAt, now) + restPerSearch * (now - began);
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
  function partAt(selectors: Selectors): Part | undefined {
    const said = readSelectors(selectors);
    const found = find(selectors, said);
    if (!found) {
      return undefined;
    }
    const { element, range } = found;
    const { seconds, shape } = said;
    const box = shape ? seenBoxOf(element) : element.getBoundingClientRect();
    const isShown = element.checkVisibility({ visibilityProperty: true });
    const boxes = range ? [...range.getClientRects()] : [box];
    return {
      ...found,
      boxes: isShown ? boxes.filter(({ width, height }) => width > 0 && height > 0) : [],
      ...(shape && { shape }),
      ...(seconds !== undefined && { seconds }),
    };
  }
  return {
    forgetWords,
    pageChanged(): void {
      isStale = true;
    },
    waits(): number | undefined {
      const wait = isBehind ? Math.max(0, mayReadAt - performance.now()) : undefined;
      isBehind = false;
      return wait;
    },
    learn(marked: Marked | undefined): void {
      for (const selectors of marked ? thingsOf(marked) : []) {
        const found = alsoUnseen((from) => meantBy(readSelectors(selectors), from));
        if (found) {
          learn(selectors, found);
        }
      }
    },
    describe(selectors: Selectors): Selectors | undefined {
      const found = alsoUnseen((from) => meantBy(readSelectors(selectors), from));
      const described = found?.range
        ? describeWords(found.range, read())?.selector
        : found && selectorsFor(found.element, undefined, read());
      if (found && described) {
        learn(described, found);
      }
      return described;
    },
    place(marked: Marked): Place | undefined {
      const own = marked.selector && findOwn(marked.source, marked.selector);
      if (own) {
        return own;
      }
      const wanted = isHere(marked.source) ? thingsOf(marked) : [];
      const [first, ...others] = wanted.flatMap((selectors) => partAt(selectors) ?? []);
      if (!first) {
        return undefined;
      }
      const { objects } = coveredBy(marked);
      const [object] = objects;
      if (object) {
        const now = objects.flatMap(({ name, anchor, was }) => {
          const thing = things.getByName({ name, anchor });
          return thing ? [{ thing, was }] : [];
        });
        const { name, anchor } = object;
        return now.length === objects.length
          ? { ...placeOfDrawn(first, now), show: () => things.show({ name, anchor }) }
          : { isSure: false, parts: [first] };
      }
      const parts = [first, ...others] as const;
      const drawing = drawnOn(parts);
      return {
        isSure: parts.length === wanted.length && parts.every(({ isSure }) => isSure),
        parts,
        ...(drawing && { drawing }),
      };
    },
  };
}
export type Finder = ReturnType<typeof openFinder>;

interface ObjectNow {
  readonly thing: DrawnThing;
  readonly was: Shape | undefined;
}
const pointsOf = ({ x, y, width, height }: Box) =>
  width === 0 && height === 0 ? [{ x, y }] : cornersOf({ x, y }, { x: x + width, y: y + height });
const movesOf = ({ thing, was }: ObjectNow): readonly Moved[] =>
  pointsOf(thing.box).flatMap((now, at) => {
    const before = was?.points[at];
    return before ? [{ was: before, now }] : [];
  });

function placeOfDrawn({ shape, ...part }: Part, objects: readonly ObjectNow[]): Place {
  const [only] = objects;
  const [first, ...others] = objects.flatMap(movesOf);
  const drawing: Drawing | undefined = shape &&
    first && { kind: shape.kind, points: movedWith(shape.points, [first, ...others]) };
  const isHidden = objects.every(({ thing }) => thing.isHidden);
  const points = drawing?.points ?? (only && pointsOf(only.thing.box)) ?? [];
  return {
    isSure: part.isSure,
    parts: [{ ...part, boxes: isHidden ? [] : [rectAround(points)] }],
    ...(drawing ? { drawing } : points.length === 1 && { drawing: { kind: "point", points } }),
  };
}

function drawnOn(parts: Place["parts"]): Drawing | undefined {
  const [first, ...others] = parts.flatMap(({ shape, boxes: [now] }) =>
    shape && now ? [{ shape, now }] : [],
  );
  if (!first) {
    return undefined;
  }
  return parts.length > 1 || isAround(first.shape)
    ? drawnAround([first, ...others])
    : drawnWithin(first.shape, first.now);
}
