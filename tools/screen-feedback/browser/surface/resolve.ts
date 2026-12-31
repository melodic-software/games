import { drawnAround, drawnWithin, isAround } from "../../core/around.ts";
import type { Target } from "../../core/generated/feedback-log.ts";
import { readSelectors, type Selectors, thingsOf } from "../../core/selectors.ts";
import type { Drawing, Shape } from "../../core/shapes.ts";
import {
  isHere,
  isInRow,
  mostLettersOfQuote,
  nameInRow,
  picturesOn,
  rowAround,
} from "./describe.ts";
import { type PageText, readPage } from "./page-text.ts";
import { seenBoxOf } from "./things.ts";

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
}
type Marked = Pick<Target, "source" | "selector" | "sf:covers">;

const ownName = /^(?:#|\[data-testid=)[^ >]+$/;
const lastTag = (path: string): string | undefined =>
  /(?:^|> )([\w-]+)(?::nth-of-type\(\d+\))?$/.exec(path)?.[1];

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
  const all = [...document.querySelectorAll(lastTag(path) ?? path)];
  const [only, ...others] = all.filter((one) => nameInRow(one, text) === name);
  return others.length === 0 ? only : undefined;
}

function findElement({ path = "", quote, name }: Read, read: () => PageText): Found | undefined {
  const all = [...document.querySelectorAll(path)];
  const [only] = all.length === 1 ? all : [];
  const found = (element: Element | undefined, isSure: boolean): Found | undefined =>
    element && { element, isSure };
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
  return found(only, !path.includes(":nth-of-type(") && !(only && isInRow(only)));
}

const search = (said: Read, read: () => PageText): Found | undefined =>
  said.path === undefined ? findWords(said.quote, read()) : findElement(said, read);

interface Known {
  readonly found: Found;
  readonly around: Element;
  readonly said: string;
}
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

export function openFinder() {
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
    return before && isThere ? { ...before.found, isSure: false } : undefined;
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
    forgetWords(): void {
      text = undefined;
    },
    learn(marked: Marked | undefined): void {
      for (const selectors of marked ? thingsOf(marked) : []) {
        const found = search(readSelectors(selectors), read);
        if (found) {
          remember(selectors, { ...found, isSure: true });
        }
      }
    },
    place(marked: Marked): Place | undefined {
      const wanted = isHere(marked.source) ? thingsOf(marked) : [];
      const [first, ...others] = wanted.flatMap((selectors) => partAt(selectors) ?? []);
      if (!first) {
        return undefined;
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
