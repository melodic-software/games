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

/**
 * Shows in one document what a click would mark. Nothing lies over the page, so a frame gets its own
 * events, and marks in itself.
 */
export function pointer(host: HTMLElement, session: DocumentSession, signal: AbortSignal) {
  const around = make("div", { class: "outline aim", hidden: true });
  const cross = make("div", { class: "cross", hidden: true });
  const cursor = new CSSStyleSheet();
  cursor.replaceSync("* { cursor: crosshair !important; }");
  let isOn = false;
  let isPressed = false;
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
    rest();
  }
  // Why: a press that began in the tool, or the second one of a double click, means nothing on the page.
  function notePress(event: Event): void {
    if (event.type === "pointerdown") {
      isPressed = true;
    } else if (event.type === "mousedown" && (event as MouseEvent).detail > 1) {
      isPressed = false;
    }
  }
  function release({ button }: PointerEvent): void {
    if (isPressed && button === 0) {
      mark();
    }
    isPressed = false;
  }
  function rest(): void {
    around.hidden = true;
    cross.hidden = true;
  }
  const isFrame = (target: EventTarget | null): boolean => target instanceof HTMLIFrameElement;
  addEventListener(
    "pointerout",
    ({ relatedTarget }) => {
      if (relatedTarget === null || relatedTarget === host || isFrame(relatedTarget)) {
        rest();
      }
    },
    { capture: true, signal },
  );

  return {
    nodes: [around, cross],
    show({ tool: active }: View): void {
      if (isOn === (active === tool)) {
        return;
      }
      isOn = !isOn;
      const others = document.adoptedStyleSheets.filter((sheet) => sheet !== cursor);
      document.adoptedStyleSheets = isOn ? [...others, cursor] : others;
      rest();
    },
    // Why: a key that is switched off gets a pointer, but no click.
    follow(event: Event): void {
      notePress(event);
      if (event instanceof PointerEvent && ["pointermove", "pointerup"].includes(event.type)) {
        cross.hidden = true;
        aim({ x: event.clientX, y: event.clientY });
        if (event.type === "pointerup") {
          release(event);
        }
      }
      if (event.type !== "pointerdown" && event.cancelable) {
        event.preventDefault();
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
