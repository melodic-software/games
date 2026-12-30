import { make, quietKey, setLatched } from "@melodic-software/design-system";

import type { DocumentSession } from "#core/wire.ts";

import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describe } from "../../surface/describe.ts";

export const tool = "point";
const step = 16;
const arrows: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The key in the panel that begins and ends it. */
export const pointKey: PanelSlice = ({ session }) => {
  let isOn = false;
  const key = quietKey({ words: word("tool.point"), icon: "spot" }, () => {
    // Why: from here on the arrows move the mark, so they must not stay with the key.
    key.blur();
    session.useTool(isOn ? undefined : tool);
  });
  return {
    node: key,
    place: "tools",
    show(view) {
      isOn = view.tool === tool;
      setLatched(key, isOn);
    },
  };
};

/** Lies over a document while the person points, so the page does not hear the click. */
export function pointCover(host: HTMLElement, session: DocumentSession) {
  const around = make("div", { class: "outline aim", hidden: true });
  const cross = make("div", { class: "cross", hidden: true });
  const node = make("div", { class: "cover takes-hands", hidden: true }, around, cross);
  let at = { x: innerWidth / 2, y: innerHeight / 2 };

  const elementAt = ({ x, y }: typeof at): Element | undefined =>
    document.elementsFromPoint(x, y).find((one) => one !== host);

  function aim(point: typeof at): void {
    at = point;
    const element = elementAt(point);
    around.hidden = element === undefined;
    if (element) {
      const { x, y, width, height } = element.getBoundingClientRect();
      Object.assign(around.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
    }
  }
  function mark(): void {
    const element = elementAt(at);
    if (!element) {
      return;
    }
    const spot = describe(element, at);
    const isSpot = spot.selector?.some((one) => one.type === "CssSelector" && one.refinedBy);
    const { x, y, width, height } = element.getBoundingClientRect();
    session.passMark({
      mark: { spot },
      gesture: { isClick: true, isJoining: false },
      box: isSpot ? { ...at, width: 0, height: 0 } : { x, y, width, height },
      windowWidth: innerWidth,
    });
  }
  node.addEventListener("pointermove", ({ clientX: x, clientY: y }) => {
    cross.hidden = true;
    aim({ x, y });
  });
  node.addEventListener("click", ({ clientX: x, clientY: y }) => {
    aim({ x, y });
    mark();
  });
  return {
    node,
    show({ tool: active }: View): void {
      node.hidden = active !== tool;
      if (node.hidden) {
        around.hidden = true;
        cross.hidden = true;
      }
    },
    press({ key, shiftKey }: KeyboardEvent): void {
      const [right, down] = arrows[key] ?? [0, 0];
      if (key === "Enter") {
        mark();
      } else if (right !== 0 || down !== 0) {
        const far = shiftKey ? 1 : step;
        const x = Math.min(innerWidth - 1, Math.max(0, at.x + right * far));
        const y = Math.min(innerHeight - 1, Math.max(0, at.y + down * far));
        cross.hidden = false;
        cross.style.left = `${x}px`;
        cross.style.top = `${y}px`;
        aim({ x, y });
      }
    },
  };
}
