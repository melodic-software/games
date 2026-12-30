import type { TextQuoteSelector } from "../../core/generated/feedback-log.ts";

const masked = "input, textarea, select, script, style, noscript, template, [data-private]";

interface Piece {
  readonly node: Text;
  readonly start: number;
  readonly end: number;
  // Why: of two spaces in a row only the first one counts.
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
const isInline = ({ parentElement }: Text): boolean =>
  parentElement !== null && getComputedStyle(parentElement).display.startsWith("inline");

function readPieces(): { readonly page: string; readonly pieces: readonly Piece[] } {
  const pieces: Piece[] = [];
  let page = "";
  const reader = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) => {
      if (node instanceof Text) {
        return NodeFilter.FILTER_ACCEPT;
      }
      return (node as Element).matches(masked) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  );
  let before: Text | undefined;
  while (reader.nextNode()) {
    const node = reader.currentNode as Text;
    const isAfterSpace = page === "" || page.endsWith(" ");
    const text = withSingleSpaces(node.data, isAfterSpace);
    const isApart = !isAfterSpace && before && !text.startsWith(" ");
    page += isApart && !(isInline(before as Text) && isInline(node)) ? " " : "";
    pieces.push({ node, start: page.length, end: page.length + text.length, isAfterSpace });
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

/** The words of a page with single spaces, without fields and masked parts, and where they stand. */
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
      const own = pieces.filter(({ node }) => element.contains(node));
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
  // Why: of words that stand there twice nobody could say which ones are meant.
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
