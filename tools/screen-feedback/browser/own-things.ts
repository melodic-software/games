import type { Mark } from "../core/compose.ts";
import type { Box } from "../core/contracts.ts";
import type { Callout } from "../core/generated/feedback-log.ts";
import { aboutCallout, aboutTool, toolSource } from "../core/own-targets.ts";
import { readSelectors } from "../core/selectors.ts";
import type { Point } from "../core/shapes.ts";
import type { Stroke, Tool } from "./slice.ts";
import { addressHere } from "./surface/describe.ts";
import { boxAround } from "./surface/look-at.ts";
import type { FindOwn } from "./surface/resolve.ts";

/** The callouts on the page, as marks need them. */
export interface CalloutsOnPage {
  calloutAt(element: Element): Callout | undefined;
  /** The card or badge that stands for it now. Undefined: there is no such callout any more. */
  nodeOf(callout: string): HTMLElement | undefined;
  /** The ids of those whose card or badge touches one of the boxes. */
  under(boxes: readonly Box[]): readonly string[];
  /** Opens it, and brings what it points to into view. */
  open(callout: string): void;
}
interface Given {
  readonly root: ShadowRoot;
  readonly callouts: CalloutsOnPage;
  readonly unfold: () => void;
}
/** What the tool shows itself, and a person can comment on. */
export interface OwnThings {
  at(point: Point, tool: Tool | undefined): Element | undefined;
  /** Undefined: it is a thing of the page. */
  describe(element: Element): Mark["target"] | undefined;
  /** Adds the callouts that a mark on the page covers. */
  withCovered(mark: Mark, stroke: Stroke): Mark;
  find: FindOwn;
}
/** For a document in a frame, which shows nothing but marks. */
export const noOwnThings: OwnThings = {
  at: () => undefined,
  describe: () => undefined,
  withCovered: (mark) => mark,
  find: () => undefined,
};

const parts = "button, textarea, a, summary, [role=slider], section";
const mostLetters = 80;
function nameOf(part: Element): string {
  // Why: a key can end with a count, and stays the same key when that changes.
  const said = part.ariaLabel ?? part.textContent.replace(/\d+$/, "");
  const words = said.replaceAll(/\s+/g, " ").trim().slice(0, mostLetters);
  return `${part.role ?? part.localName} "${words}"`;
}

export function openOwnThings({ root, callouts, unfold }: Given): OwnThings {
  const isShown = (element: Element): boolean =>
    element.checkVisibility({ visibilityProperty: true });
  return {
    at({ x, y }, tool) {
      const element = tool?.takesClick ? root.elementFromPoint(x, y) : null;
      if (!element || element === root.host) {
        return undefined;
      }
      const callout = callouts.calloutAt(element);
      const part = tool?.takesTool ? element.closest(parts) : null;
      return (callout && callouts.nodeOf(callout.id)) ?? part ?? undefined;
    },
    describe(element) {
      if (element.getRootNode() !== root) {
        return undefined;
      }
      const callout = callouts.calloutAt(element);
      return callout
        ? aboutCallout(callout, addressHere())
        : aboutTool(nameOf(element), addressHere());
    },
    withCovered(mark, stroke) {
      const ends = [stroke[0], stroke.at(-1) ?? stroke[0]];
      // Why: an arrow only passes over what lies between its ends.
      const boxes = mark.about
        ? ends.map((point) => ({ ...point, width: 0, height: 0 }))
        : [boxAround(stroke)];
      const [first, ...others] = [...(mark.target["sf:covers"] ?? []), ...callouts.under(boxes)];
      return first === undefined
        ? mark
        : { ...mark, target: { ...mark.target, "sf:covers": [first, ...others] } };
    },
    find(source, selectors) {
      const isTool = source === toolSource;
      const { name } = readSelectors(selectors);
      const element = isTool
        ? [...root.querySelectorAll(parts)].find((one) => nameOf(one) === name)
        : callouts.nodeOf(source);
      return (
        element && {
          element,
          isSure: true,
          boxes: isShown(element) ? [element.getBoundingClientRect()] : [],
          bringIntoView: isTool ? unfold : () => callouts.open(source),
        }
      );
    },
  };
}
