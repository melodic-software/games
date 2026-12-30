import { make } from "@melodic-software/design-system";

import type { Mark } from "../../core/compose.ts";
import type { Box } from "../../core/contracts.ts";
import type { Point } from "../../core/shapes.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { isClick, type Stroke, type Tool, type View } from "../slice.ts";
import { line } from "./line.ts";
import { lookAt } from "./look-at.ts";
import type { Finder } from "./resolve.ts";
import { thingAt } from "./things.ts";

const step = 16;
const arrows: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const inWindow = ({ x, y }: Point): Point => ({
  x: Math.min(innerWidth - 1, Math.max(0, x)),
  y: Math.min(innerHeight - 1, Math.max(0, y)),
});

const sizeOf = ({ x, y, width, height }: DOMRect): Box => ({ x, y, width, height });

interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly session: DocumentSession;
  readonly tools: readonly Tool[];
  readonly signal: AbortSignal;
}

/**
 * Turns mouse, touch and keys into one stroke, and gives it to the active tool. Nothing lies over the
 * page, so a frame gets its own events, and marks in itself.
 */
export function openPointer({ host, finder, session, tools, signal }: Given) {
  const aim = line("aim");
  const drawing = line("drawing");
  const cross = make("div", { class: "cross", hidden: true });
  const sheet = new CSSStyleSheet();
  // Why: a finger that draws must not move the page.
  // Why: styles take a disabled key away from the pointer, and a click would mean what lies behind it.
  sheet.replaceSync(`
    * { cursor: crosshair !important; touch-action: none !important; }
    :disabled, [aria-disabled="true"] { pointer-events: auto !important; }
  `);
  let tool: Tool | undefined;
  let stroke: Stroke | undefined;
  let start: { readonly thing: Element; readonly corner: Point } | undefined;
  let isPressed = false;
  // Why: who cannot hold a button down begins with one click or key and ends with another.
  let isHeld = false;
  let at: Point = { x: innerWidth / 2, y: innerHeight / 2 };

  function rest(): void {
    aim.draw("");
    cross.hidden = true;
  }
  function endStroke(): void {
    stroke = undefined;
    start = undefined;
    isHeld = false;
    drawing.draw("");
  }
  // Why: a page can scroll or change under a stroke, and what is drawn stays on its thing.
  function keepOnThing(): void {
    if (!stroke || !start) {
      return;
    }
    const { thing, corner } = start;
    if (!thing.isConnected) {
      endStroke();
      return;
    }
    const { x, y } = thing.getBoundingClientRect();
    const moved = (point: Point): Point => ({
      x: point.x + x - corner.x,
      y: point.y + y - corner.y,
    });
    const [first, ...others] = stroke;
    stroke = [moved(first), ...others.map(moved)];
    start = { thing, corner: { x, y } };
  }
  function moveTo(point: Point): void {
    at = inWindow(point);
    keepOnThing();
    if (stroke) {
      stroke = [...stroke, at];
      drawing.draw(tool?.draw(stroke) ?? "");
    }
    const thing = stroke && !isClick(stroke) ? undefined : thingAt(at, host);
    aim.draw(thing ? pathAround(thing) : "");
  }
  function pathAround(thing: Element): string {
    const { x, y, width, height } = thing.getBoundingClientRect();
    return `M${x} ${y}h${width}v${height}h${-width}z`;
  }
  function begin(): void {
    const thing = thingAt(at, host);
    if (!thing) {
      return;
    }
    const { x, y } = thing.getBoundingClientRect();
    stroke = [at];
    start = { thing, corner: { x, y } };
    // Why: the mark is about the picture that the person saw when they pressed.
    if (thing instanceof HTMLVideoElement) {
      thing.pause();
    }
  }
  function pass(mark: Mark | undefined, isJoining: boolean): void {
    const { spot, about } = mark ?? {};
    const from =
      about?.type === "SpecificResource" && about.purpose === "linking" ? about : undefined;
    finder.forgetWords();
    finder.learn(spot?.selector);
    finder.learn(from?.selector);
    const look = spot && lookAt({ spot, from }, finder, host);
    if (!mark || !look) {
      return;
    }
    session.passMark({
      mark,
      gesture: { isJoining },
      box: sizeOf(look.box),
      ...(look.arrow && { arrow: sizeOf(look.arrow) }),
      path: look.path,
      window: { width: innerWidth, height: innerHeight },
    });
    rest();
  }
  function finish(isJoining: boolean): void {
    keepOnThing();
    const [done, first] = [stroke, start?.thing];
    const isOnlyClick = done !== undefined && isClick(done);
    if (tool && isOnlyClick && !tool.takesClick && !isHeld) {
      isHeld = true;
      return;
    }
    endStroke();
    if (tool && done && first && (tool.takesClick || !isOnlyClick)) {
      pass(tool.mark(done, first, host), isJoining);
    }
  }

  function press({ isPrimary, button }: PointerEvent): void {
    if (isPrimary && button === 0) {
      isPressed = true;
      if (!stroke) {
        begin();
      }
    }
  }
  function release(event: PointerEvent): void {
    if (isPressed && event.isPrimary && event.button === 0) {
      isPressed = false;
      finish(event.shiftKey);
    }
  }
  function followPointer(event: PointerEvent): void {
    if (event.type === "pointercancel") {
      isPressed = false;
      endStroke();
    } else if (event.isPrimary) {
      cross.hidden = true;
      moveTo({ x: event.clientX, y: event.clientY });
      if (event.type === "pointerdown") {
        press(event);
      } else if (event.type === "pointerup") {
        release(event);
      }
    }
  }
  // Why: a second press at the same place is a double click, and means nothing on the page.
  function dropSecondPress({ type, detail }: Event & { readonly detail?: unknown }): void {
    if (type === "mousedown" && Number(detail) > 1) {
      isPressed = false;
      if (!isHeld) {
        endStroke();
      }
    }
  }

  // Why: Enter is a whole click, and Space presses the pointer down or lets it go.
  function pressByKey(isWholeClick: boolean, isJoining: boolean): void {
    if (stroke) {
      finish(isJoining);
      return;
    }
    begin();
    if (isWholeClick) {
      finish(isJoining);
    } else {
      isHeld = true;
    }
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
    nodes: [aim.node, drawing.node, cross],
    show({ tool: active }: Pick<View, "tool">): void {
      const next = tools.find(({ name }) => name === active);
      if (next === tool) {
        return;
      }
      tool = next;
      const others = document.adoptedStyleSheets.filter((one) => one !== sheet);
      document.adoptedStyleSheets = tool ? [...others, sheet] : others;
      endStroke();
      rest();
      pass(tool?.begin?.(), false);
    },
    // Why: a stroke that has begun goes on over the panel.
    isDrawing: (event: Event): boolean => isPressed && event instanceof MouseEvent,
    // Why: a key that is switched off gets a pointer, but no click.
    follow(event: Event): void {
      if (event instanceof PointerEvent && /^pointer/.test(event.type)) {
        followPointer(event);
      }
      dropSecondPress(event);
      if (event.type !== "pointerdown" && event.cancelable) {
        event.preventDefault();
      }
    },
    press({ key, shiftKey }: KeyboardEvent): void {
      const [right, down] = arrows[key] ?? [0, 0];
      if (key === "Enter" || key === " ") {
        pressByKey(key === "Enter", shiftKey);
      } else if (right !== 0 || down !== 0) {
        const far = shiftKey ? 1 : step;
        moveTo({ x: at.x + right * far, y: at.y + down * far });
        cross.hidden = false;
        cross.style.left = `${at.x}px`;
        cross.style.top = `${at.y}px`;
      }
    },
    giveUp(): boolean {
      const hadStroke = stroke !== undefined;
      endStroke();
      return hadStroke;
    },
  };
}
