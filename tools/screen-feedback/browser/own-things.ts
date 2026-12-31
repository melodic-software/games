import type { Mark } from "../core/compose.ts";
import type { Where } from "../core/contracts.ts";
import type { Callout } from "../core/generated/feedback-log.ts";
import { aboutTool, toolSource } from "../core/own-targets.ts";
import { readSelectors } from "../core/selectors.ts";
import { type Box, boxAround, type Point } from "../core/shapes.ts";
import type { Tool } from "./slice.ts";
import { addressHere } from "./surface/describe.ts";
import type { FindOwn } from "./surface/resolve.ts";

export interface Answering {
  readonly target: Mark["target"];
  readonly where?: Where;
}
export interface CalloutsOnPage {
  answerTo(callout: Callout): Answering;
  calloutAt(element: Element): Callout | undefined;
  nodeOf(callout: string): HTMLElement | undefined;
  under(boxes: readonly Box[]): readonly string[];
  open(callout: string): void;
}
interface Given {
  readonly root: ShadowRoot;
  readonly callouts: CalloutsOnPage;
  readonly unfold: () => void;
}
export interface OwnThings {
  at(point: Point, tool: Tool | undefined): Element | undefined;
  describe(element: Element): Answering | undefined;
  withCovered(mark: Mark, drawn: readonly Point[]): Mark;
  find: FindOwn;
}
export const noOwnThings: OwnThings = {
  at: () => undefined,
  describe: () => undefined,
  withCovered: (mark) => mark,
  find: () => undefined,
};

const parts = "button, textarea, a, summary, [role=slider], section";
const mostLetters = 80;
function nameOf(part: Element): string {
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
        ? callouts.answerTo(callout)
        : { target: aboutTool(nameOf(element), addressHere()) };
    },
    withCovered(mark, drawn) {
      const ends = [...drawn.slice(0, 1), ...drawn.slice(-1)];
      const boxes = mark.about
        ? ends.map((point) => ({ ...point, width: 0, height: 0 }))
        : [boxAround(drawn)];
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
          isSure: true,
          parts: [
            {
              element,
              isSure: true,
              boxes: isShown(element) ? [element.getBoundingClientRect()] : [],
            },
          ],
          bringIntoView: isTool ? unfold : () => callouts.open(source),
        }
      );
    },
  };
}
