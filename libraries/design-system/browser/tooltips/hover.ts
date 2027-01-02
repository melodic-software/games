import { controlUnder } from "./tooltip-text.ts";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
interface Point {
  readonly x: number;
  readonly y: number;
}
interface HoveredTooltip {
  readonly node: HTMLElement;
  readonly control: HTMLElement | undefined;
  readonly isCrossed: boolean;
  openSoon(control: HTMLElement): void;
  cancelOpening(control: HTMLElement): void;
  closeSoon(): void;
  closeShown(): void;
  stay(): void;
}
interface Hover {
  readonly root: ShadowRoot;
  readonly tooltip: HoveredTooltip;
  readonly signal: AbortSignal;
}

const isWithin = (value: number, from: number, to: number): boolean => value >= from && value <= to;
const holds = ({ left, right, top, bottom }: Box, { x, y }: Point): boolean =>
  isWithin(x, left, right) && isWithin(y, top, bottom);

function isInGap(point: Point, one: Box, other: Box): boolean {
  const [left, right] = [Math.min(one.left, other.left), Math.max(one.right, other.right)];
  const [top, bottom] = [Math.min(one.top, other.top), Math.max(one.bottom, other.bottom)];
  const across = { from: Math.min(one.right, other.right), to: Math.max(one.left, other.left) };
  const down = { from: Math.min(one.bottom, other.bottom), to: Math.max(one.top, other.top) };
  return (
    holds({ left: across.from, right: across.to, top, bottom }, point) ||
    holds({ left, right, top: down.from, bottom: down.to }, point)
  );
}

function distanceTo({ left, right, top, bottom }: Box, { x, y }: Point): number {
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
}

export function followMouse({ root, tooltip, signal }: Hover) {
  let place: Element | undefined;
  let under: HTMLElement | undefined;
  let pressed: { readonly control: HTMLElement; readonly box: Box } | undefined;
  let last: Point = { x: 0, y: 0 };

  function holdsOpen(): boolean {
    const isOnTooltip = place !== undefined && tooltip.node.contains(place);
    return tooltip.control !== undefined && (isOnTooltip || under === tooltip.control);
  }
  function leave(control: HTMLElement, to: Point): void {
    const card = tooltip.node.getBoundingClientRect();
    const isNearer = distanceTo(card, to) <= distanceTo(card, last);
    if (isNearer && isInGap(to, control.getBoundingClientRect(), card)) {
      tooltip.closeSoon();
    } else {
      tooltip.closeShown();
    }
  }
  function hasLeftPressed(to: Point): boolean {
    if (!pressed || under === pressed.control) {
      return false;
    }
    const isReplaced = !pressed.control.checkVisibility();
    return !(isReplaced && holds(pressed.box, to));
  }
  function arriveFrom(before: HTMLElement | undefined): void {
    if (before && before !== tooltip.control) {
      tooltip.cancelOpening(before);
    }
    if (under && under !== tooltip.control && !pressed) {
      tooltip.openSoon(under);
    }
  }
  function moveTo(target: Element | undefined, to: Point): void {
    const { control } = tooltip;
    const wasHeld = holdsOpen() || tooltip.isCrossed;
    const before = under;
    under = controlUnder(target);
    place = target;
    if (holdsOpen()) {
      tooltip.stay();
    } else if (control && wasHeld) {
      leave(control, to);
    }
    last = to;
    const isReleased = hasLeftPressed(to);
    if (isReleased) {
      pressed = undefined;
    }
    if (isReleased || under !== before) {
      arriveFrom(before);
    }
  }
  function hear(
    node: EventTarget,
    kind: "pointermove" | "pointerleave" | "pointerdown",
    act: (event: PointerEvent) => void,
  ): void {
    const actForMouse = (event: Event): void => {
      if (event instanceof PointerEvent && event.pointerType !== "touch") {
        act(event);
      }
    };
    node.addEventListener(kind, actForMouse, { signal, capture: kind !== "pointerleave" });
  }
  hear(root, "pointermove", ({ target, x, y }) =>
    moveTo(target instanceof Element ? target : undefined, { x, y }),
  );
  hear(globalThis, "pointermove", ({ target, x, y }) => {
    if (tooltip.isCrossed && target !== root.host) {
      moveTo(undefined, { x, y });
    }
  });
  for (const edge of [root.host, root]) {
    hear(edge, "pointerleave", ({ x, y }) => moveTo(undefined, { x, y }));
  }
  hear(root, "pointerdown", () => {
    pressed = under && { control: under, box: under.getBoundingClientRect() };
  });
  return { isStillOnPressed: (control: HTMLElement): boolean => control === pressed?.control };
}
