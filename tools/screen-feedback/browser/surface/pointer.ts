import { isMenuKey, type MenuRow, make } from "@melodic-software/design-system";

import type { Mark } from "../../core/compose.ts";
import type { Where } from "../../core/contracts.ts";
import type { Point } from "../../core/shapes.ts";
import { isClick, type Stroke, withShift } from "../../core/sides.ts";
import type { DocumentSession } from "../../core/wire.ts";
import type { DrawnObjects } from "../adapter.ts";
import { arrows } from "../keys.ts";
import type { OwnThings } from "../own-things.ts";
import { stopDefault } from "../passive-events.ts";
import type { Tool, View } from "../slice.ts";
import { line } from "./line.ts";
import { passMark } from "./pass-mark.ts";
import type { Finder } from "./resolve.ts";
import { thingAt } from "./things.ts";
import { thingDrawnAt, withThing } from "./things-drawn.ts";

const step = 16;
const restOfPress: readonly string[] = [
  "mousedown",
  "mouseup",
  "click",
  "dblclick",
  "contextmenu",
  "touchend",
];
const rightPress: readonly string[] = [
  "pointerdown",
  "mousedown",
  "pointerup",
  "mouseup",
  "auxclick",
  "contextmenu",
];
const inWindow = ({ x, y }: Point): Point => ({
  x: Math.min(innerWidth - 1, Math.max(0, x)),
  y: Math.min(innerHeight - 1, Math.max(0, y)),
});

interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly own: OwnThings;
  readonly things: DrawnObjects;
  readonly session: Pick<DocumentSession, "pass" | "passMark" | "useTool">;
  readonly tools: readonly Tool[];
  readonly marksFrames: boolean;
  readonly commentAt: (point: Point) => string | undefined;
  readonly contextMenus:
    | { openAt(point: Point): void; isOnThing(point: Point): boolean; closes(): boolean }
    | undefined;
  readonly signal: AbortSignal;
}

export function openPointer({
  host,
  finder,
  own,
  things,
  session,
  tools,
  marksFrames,
  commentAt,
  contextMenus,
  signal,
}: Given) {
  const aim = line("aim");
  const drawing = line("drawing");
  const cross = make("div", { class: "cross", hidden: true });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    * { cursor: crosshair !important; touch-action: none !important; }
    :disabled, [aria-disabled="true"] { pointer-events: auto !important; }
    ${marksFrames ? "iframe { pointer-events: none !important; }" : ""}
  `);
  let tool: Tool | undefined;
  let stroke: Stroke | undefined;
  let start: { readonly thing: Element; readonly corner: Point } | undefined;
  let isPressed = false;
  let isPressEnding = false;
  let isRightPressOnThing = false;
  let isHeld = false;
  let isShiftHeld = false;
  let at: Point = { x: innerWidth / 2, y: innerHeight / 2 };

  const thingHere = (point: Point): Element | undefined =>
    own.at(point, tool) ?? thingAt(point, host);
  const isOverOwn = (point: Point): boolean =>
    commentAt(point) !== undefined || own.at(point, tool) !== undefined;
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
  const shifted = (drawn: Stroke): ReturnType<typeof withShift> =>
    withShift(drawn, {
      isHeld: isShiftHeld,
      makesBox: tool?.makesBox ?? false,
      room: { width: innerWidth - 1, height: innerHeight - 1 },
    });
  function drawStroke(): void {
    drawing.draw((stroke && tool?.draw(shifted(stroke).stroke)) ?? "");
  }
  function noteShift(isDown: boolean): void {
    if (isDown !== isShiftHeld) {
      isShiftHeld = isDown;
      drawStroke();
    }
  }
  function moveTo(point: Point): void {
    at = inWindow(point);
    keepOnThing();
    if (stroke) {
      stroke = [...stroke, at];
      drawStroke();
    }
    const isAiming = (!stroke || isClick(stroke)) && commentAt(at) === undefined;
    const thing = isAiming ? thingHere(at) : undefined;
    aim.draw(thing ? pathAround(thing) : "");
  }
  function pathAround(thing: Element): string {
    const { x, y, width, height } =
      thingDrawnAt(things, thing, at)?.box ?? thing.getBoundingClientRect();
    return `M${x} ${y}h${width}v${height}h${-width}z`;
  }
  function begin(): void {
    const thing = thingHere(at);
    if (!thing) {
      return;
    }
    const { x, y } = thing.getBoundingClientRect();
    stroke = [at];
    start = { thing, corner: { x, y } };
    if (thing instanceof HTMLVideoElement) {
      thing.pause();
    }
  }
  function pass(mark: Mark | undefined, isJoining: boolean, known?: Where): void {
    if (mark && passMark({ host, finder, session }, mark, { isJoining }, known)) {
      rest();
    }
  }
  function passWith(used: Tool, done: Stroke, first: Element, isJoining: boolean): void {
    const said = isClick(done) ? own.describe(first) : undefined;
    const plain = said ? undefined : used.mark(done, first, host);
    const thing = isClick(done) ? thingDrawnAt(things, first, done[0]) : undefined;
    const mark = plain && thing ? withThing(plain, thing) : plain;
    pass(
      said ? { target: said.target } : mark && own.withCovered(mark, done),
      isJoining,
      said?.where,
    );
    if (used.takesTool) {
      session.useTool(undefined);
    }
  }
  function finish(): void {
    keepOnThing();
    const [done, first] = [stroke, start?.thing];
    const isOnlyClick = done !== undefined && isClick(done);
    const pressed = isOnlyClick && !isHeld && !isShiftHeld ? commentAt(at) : undefined;
    if (pressed !== undefined) {
      endStroke();
      session.pass({ type: "open-comment", comment: pressed });
      return;
    }
    if (tool && isOnlyClick && !tool.takesClick && !isHeld) {
      isHeld = true;
      return;
    }
    endStroke();
    if (tool && done && first && (tool.takesClick || !isOnlyClick)) {
      const { stroke: drawn, isJoining } = shifted(done);
      passWith(tool, drawn, first, isJoining);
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
      isPressEnding = true;
      finish();
    }
  }
  function followPointer(event: PointerEvent): void {
    noteShift(event.shiftKey);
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
  function dropSecondPress({ type, detail }: Event & { readonly detail?: unknown }): void {
    if (type === "mousedown" && Number(detail) > 1) {
      isPressed = false;
      if (!isHeld) {
        endStroke();
      }
    }
  }

  function openMenuAt(point: Point): void {
    isPressed = false;
    endStroke();
    rest();
    contextMenus?.openAt(point);
  }
  function markAt(used: Tool, point: Point): void {
    at = point;
    const thing = thingHere(point);
    if (thing) {
      passWith(used, [point], thing, false);
    }
  }
  function pressByKey(isHolding: boolean): void {
    if (stroke) {
      finish();
      return;
    }
    begin();
    if (isHolding) {
      isHeld = true;
    } else {
      finish();
    }
  }

  function takeWhileMarking(event: Event): void {
    if (event.type === "pointerdown" && contextMenus?.closes()) {
      return;
    }
    if (event.type === "contextmenu" && event instanceof MouseEvent) {
      openMenuAt(cross.hidden ? { x: event.clientX, y: event.clientY } : at);
    } else if (event instanceof PointerEvent && /^pointer/.test(event.type)) {
      followPointer(event);
    }
    dropSecondPress(event);
    if (event.type !== "pointerdown") {
      stopDefault(event);
    }
  }

  function takesRightPress(event: Event): boolean {
    if (!(event instanceof MouseEvent && rightPress.includes(event.type))) {
      return false;
    }
    const { type, button, clientX: x, clientY: y } = event;
    if (type === "pointerdown") {
      isRightPressOnThing = button === 2 && contextMenus?.isOnThing({ x, y }) === true;
    }
    if (isRightPressOnThing && type === "contextmenu") {
      contextMenus?.closes();
      contextMenus?.openAt({ x, y });
    }
    return isRightPressOnThing;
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
    takes: (event: Event): boolean =>
      tool !== undefined &&
      event instanceof MouseEvent &&
      (isPressed || isOverOwn({ x: event.clientX, y: event.clientY })),
    takesPointer(event: Event): boolean {
      isPressEnding &&= event.type !== "pointerdown";
      if (!tool) {
        const isEnd = isPressEnding && restOfPress.includes(event.type);
        const isTaken = isEnd || takesRightPress(event);
        if (isTaken && event.type !== "pointerdown") {
          stopDefault(event);
        }
        return isTaken;
      }
      takeWhileMarking(event);
      return true;
    },
    noteKey({ shiftKey }: KeyboardEvent): void {
      isPressEnding = false;
      noteShift(shiftKey);
    },
    rowsAt: (point: Point): readonly MenuRow[] =>
      tools.flatMap((one) =>
        one.inPageMenu && thingHere(point)
          ? [{ ...one.inPageMenu, choose: () => markAt(one, point) }]
          : [],
      ),
    press(event: KeyboardEvent, isForArea: boolean): void {
      const { key, shiftKey } = event;
      const [right, down] = arrows[key] ?? [0, 0];
      if (isMenuKey(event)) {
        openMenuAt(at);
      } else if (key === "Enter" || key === " ") {
        pressByKey(key === " " && (isForArea || !tool?.takesClick));
      } else if (right !== 0 || down !== 0) {
        const far = shiftKey ? 1 : step;
        moveTo({ x: at.x + right * far, y: at.y + down * far });
        cross.hidden = false;
        cross.style.left = `${at.x}px`;
        cross.style.top = `${at.y}px`;
      }
    },
    giveUp(): boolean {
      const wasSeen = stroke !== undefined && !isClick(stroke);
      endStroke();
      return wasSeen;
    },
  };
}
