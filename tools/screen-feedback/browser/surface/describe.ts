import { pageAt, withoutSecrets } from "../../core/address.ts";
import { newId } from "../../core/annotation.ts";
import type { Spot } from "../../core/generated/feedback-log.ts";
import { quoteOf } from "../../core/moment.ts";
import type { FrameHere } from "../../core/wire.ts";

interface Point {
  readonly x: number;
  readonly y: number;
}
type Selector = NonNullable<Spot["selector"]>[number];

const drawn = ["canvas", "img", "svg", "video", "picture", "object", "embed", "iframe"].join();
const masked = "input, textarea, select, script, style, noscript, template, [data-private]";
const row = "tr, li, [role=row], [role=listitem], [role=option]";
const testId = "data-testid";
// Why: an id that a framework counts up is another one after the next start.
const countedId = /\d{3,}|^[:_]|^(?:radix|headlessui|react)/i;
const mostLettersOfQuote = 200;

export const addressHere = (): string => withoutSecrets(location.href);
export const isHere = (address: string): boolean => pageAt(address) === pageAt(addressHere());

/** Says which element is meant in ways that also hold after a change of the page. */
export function describe(element: Element, point: Point): Omit<Spot, "state"> {
  const quote = quoteFrom(element);
  const place: Selector = {
    type: "CssSelector",
    value: selectorOf(element),
    ...(isOnlySurface(element, quote !== undefined) && {
      refinedBy: pointIn(element, point),
    }),
  };
  return {
    type: "SpecificResource",
    id: newId(),
    source: addressHere(),
    selector: quote ? [place, quote] : [place],
  };
}

/** Says which of its frames a page means. The address of what stands in it can be the same in two of them. */
export const describeFrame = (element: Element): FrameHere => ({
  type: "SpecificResource",
  source: addressHere(),
  selector: [{ type: "CssSelector", value: selectorOf(element) }],
});

const isOnlySurface = (element: Element, hasQuote: boolean): boolean =>
  element.matches(drawn) ||
  (!hasQuote && element.childElementCount > 0) ||
  element === document.documentElement;

function pointIn(element: Element, { x, y }: Point) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const size = `${Math.round(width)} ${Math.round(height)}`;
  const at = `${Math.round(x - left)} ${Math.round(y - top)}`;
  const value = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size}"><path d="M${at}h0"/></svg>`;
  return { type: "SvgSelector", value } as const;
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
    const same = [...(parentElement?.children ?? [])].filter((one) => one.localName === localName);
    // Why: a frame that is added later must not change what the one before it is called.
    const isNumbered = same.length > 1 || localName === "iframe";
    const nth = isNumbered ? `:nth-of-type(${same.indexOf(at) + 1})` : "";
    steps.unshift(`${CSS.escape(localName)}${nth}`);
  }
  return steps.join(" > ");
}

function quoteFrom(element: Element) {
  const around = element.closest(row) ?? element;
  const { page, partOf } = readPage();
  const part = partOf(element);
  if (!part || part.end - part.start > mostLettersOfQuote) {
    return undefined;
  }
  return quoteOf(page, part, partOf(around) ?? part);
}

function readPage() {
  const nodes: {
    readonly node: Text;
    readonly start: number;
    readonly end: number;
  }[] = [];
  let page = "";
  const isInline = (node: Text): boolean => {
    const parent = node.parentElement;
    return parent !== null && getComputedStyle(parent).display.startsWith("inline");
  };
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
    const text = node.data.replaceAll(/\s+/g, " ");
    const isApart = before !== undefined && !(isInline(before) && isInline(node));
    const hasSpace = page === "" || page.endsWith(" ");
    page += isApart && !hasSpace && !text.startsWith(" ") ? " " : "";
    const start = page.length;
    page += hasSpace ? text.trimStart() : text;
    nodes.push({ node, start, end: page.length });
    before = node;
  }
  return {
    page,
    partOf(element: Element) {
      const own = nodes.filter(({ node }) => element.contains(node));
      const [first, last] = [own[0], own.at(-1)];
      if (!first || !last) {
        return undefined;
      }
      const text = page.slice(first.start, last.end);
      const start = first.start + text.length - text.trimStart().length;
      return text.trim() === "" ? undefined : { start, end: start + text.trim().length };
    },
  };
}
