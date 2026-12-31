import type { TextQuoteSelector } from "../../core/generated/feedback-log.ts";
import { key as pressedKey } from "./things.ts";

const masked = "input, textarea, select, script, style, noscript, template, [data-private]";

interface TextHere {
  readonly node: Text;
  readonly holders: readonly Element[];
  readonly isAfterBreak: boolean;
}
interface Piece extends TextHere {
  readonly start: number;
  readonly end: number;
  readonly isAfterSpace: boolean;
}
export interface Part {
  readonly start: number;
  readonly end: number;
}

const withSingleSpaces = (text: string, isAfterSpace: boolean): string => {
  const single = text.replaceAll(/\s+/g, " ");
  return isAfterSpace ? single.trimStart() : single;
};
const isInline = (element: Element): boolean =>
  /^(?:inline|contents)/.test(getComputedStyle(element).display) && !element.matches(pressedKey);

function* aroundUpTo(node: Node, other: Node): Generator<Element> {
  for (let at = node.parentElement; at && !at.contains(other); at = at.parentElement) {
    yield at;
  }
}
const areInOneLine = (one: Text, other: Text): boolean =>
  [...aroundUpTo(one, other), ...aroundUpTo(other, one)].every(isInline);

function* textsIn(root: Node, holders: readonly Element[] = []): Generator<TextHere> {
  const reader = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) => {
      if (node instanceof Text) {
        return NodeFilter.FILTER_ACCEPT;
      }
      const element = node as Element;
      if (element.matches(masked)) {
        return NodeFilter.FILTER_REJECT;
      }
      return element.shadowRoot || element.localName === "br"
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  );
  let isAfterBreak = false;
  while (reader.nextNode()) {
    const node = reader.currentNode;
    if (node instanceof Text) {
      yield { node, holders, isAfterBreak };
    }
    isAfterBreak = node instanceof HTMLBRElement;
    if (node instanceof Element && node.shadowRoot) {
      yield* textsIn(node.shadowRoot, [...holders, node]);
    }
  }
}

function readPieces(): { readonly page: string; readonly pieces: readonly Piece[] } {
  const pieces: Piece[] = [];
  let page = "";
  let before: Text | undefined;
  for (const { node, holders, isAfterBreak } of textsIn(document.body)) {
    const isAfterSpace = page === "" || page.endsWith(" ");
    const text = withSingleSpaces(node.data, isAfterSpace);
    const isJoined = !isAfterSpace && before && !text.startsWith(" ");
    page += isJoined && (isAfterBreak || !areInOneLine(before as Text, node)) ? " " : "";
    pieces.push({
      node,
      holders,
      isAfterBreak,
      start: page.length,
      end: page.length + text.length,
      isAfterSpace,
    });
    page += text;
    before = node;
  }
  return { page, pieces };
}

function offsetIn({ node, start, isAfterSpace }: Piece, position: number): number {
  const isThere = (length: number): boolean =>
    withSingleSpaces(node.data.slice(0, length), isAfterSpace).length > position - start;
  let [low, high] = [0, node.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isThere(middle + 1)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

export function readPage() {
  const { page, pieces } = readPieces();

  function trimmed(start: number, end: number): Part | undefined {
    const text = page.slice(start, end);
    const from = start + text.length - text.trimStart().length;
    return text.trim() === "" ? undefined : { start: from, end: from + text.trim().length };
  }
  const parts = new Map<Element, Part | undefined>();
  function partOf(element: Element): Part | undefined {
    if (!parts.has(element)) {
      const own = pieces.filter(
        ({ node, holders }) =>
          element.contains(node) || holders.some((holder) => element.contains(holder)),
      );
      const [first, last] = [own[0], own.at(-1)];
      parts.set(element, first && last && trimmed(first.start, last.end));
    }
    return parts.get(element);
  }
  function partIn(range: Range): Part | undefined {
    const own = pieces.filter(({ node }) => range.intersectsNode(node));
    const [first, last] = [own[0], own.at(-1)];
    const positionIn = ({ node, start, isAfterSpace }: Piece, offset: number): number =>
      start + withSingleSpaces(node.data.slice(0, offset), isAfterSpace).length;
    return (
      first &&
      last &&
      trimmed(
        first.node === range.startContainer ? positionIn(first, range.startOffset) : first.start,
        last.node === range.endContainer ? positionIn(last, range.endOffset) : last.end,
      )
    );
  }
  function find({ prefix = "", exact, suffix = "" }: TextQuoteSelector): Part | undefined {
    const whole = prefix + exact + suffix;
    const at = page.indexOf(whole);
    const start = at + prefix.length;
    return at < 0 || at !== page.lastIndexOf(whole)
      ? undefined
      : { start, end: start + exact.length };
  }
  function rangeOf({ start, end }: Part): Range | undefined {
    const first = pieces.find((piece) => piece.end > start);
    const last = pieces.find((piece) => piece.end >= end);
    if (!first || !last) {
      return undefined;
    }
    const range = new Range();
    range.setStart(first.node, offsetIn(first, start));
    range.setEnd(last.node, offsetIn(last, end - 1) + 1);
    return range;
  }
  return { page, partOf, partIn, find, rangeOf };
}
export type PageText = ReturnType<typeof readPage>;
