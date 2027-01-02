import type { PointInWindow } from "../placement/place-beside.ts";
import { hearFirst } from "./hear-first.ts";

interface LongPress<Found> {
  readonly find: (target: EventTarget | null, at: PointInWindow) => Found | undefined;
  readonly open: (found: Found, at: PointInWindow) => boolean;
}
interface InRoot extends LongPress<HTMLElement> {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
}
interface Press {
  readonly finger: number;
  readonly x: number;
  readonly y: number;
  readonly opening: number;
  isReading: boolean;
  isDown: boolean;
}

const holdMilliseconds = 500;
/** How far a finger or a pointer may stray and still counts as at rest. */
export const pixelsOfRest = 10;
const kinds = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "keydown",
  "mousedown",
  "click",
  "contextmenu",
] as const;

/**
 * Follows a finger that may come to rest. `takes` is given each event of a place, and answers true
 * for one that belongs to the long press alone. `open` answers false where nothing opened.
 */
export function followLongPress<Found>({ find, open }: LongPress<Found>) {
  let press: Press | undefined;

  function forget(): void {
    clearTimeout(press?.opening);
    press = undefined;
  }
  function rest({ pointerId, clientX: x, clientY: y }: PointerEvent, found: Found): void {
    const opening = window.setTimeout(() => {
      if (press && open(found, { x, y })) {
        press.isReading = true;
      } else {
        forget();
      }
    }, holdMilliseconds);
    press = { finger: pointerId, x, y, opening, isReading: false, isDown: true };
  }
  function begin(event: PointerEvent): void {
    const { isPrimary, pointerType, target, clientX: x, clientY: y } = event;
    if (isPrimary || !press?.isReading) {
      forget();
    }
    const found = isPrimary && pointerType === "touch" ? find(target, { x, y }) : undefined;
    if (found !== undefined) {
      rest(event, found);
    }
  }
  function move({ pointerId, clientX, clientY }: PointerEvent): void {
    if (press?.finger === pointerId && !press.isReading) {
      const moved = Math.hypot(clientX - press.x, clientY - press.y);
      if (moved > pixelsOfRest) {
        forget();
      }
    }
  }
  function lift({ pointerId }: PointerEvent): void {
    if (press?.finger !== pointerId) {
      return;
    }
    press.isDown = false;
    if (!press.isReading) {
      forget();
    }
  }
  return {
    forget,
    takes(event: Event): boolean {
      switch (event.type) {
        case "pointerdown":
          begin(event as PointerEvent);
          return false;
        case "pointermove":
          move(event as PointerEvent);
          return false;
        case "pointerup":
        case "pointercancel":
          lift(event as PointerEvent);
          return false;
        case "keydown":
          if (press && !press.isDown) {
            forget();
          }
          return false;
        case "mousedown":
        case "click": {
          const isFromKeyboard = (event as MouseEvent).detail === 0;
          return press?.isReading === true && !isFromKeyboard;
        }
        case "contextmenu":
          return press !== undefined;
        default:
          return false;
      }
    },
  };
}

export function openOnLongPress({ root, signal, find, open }: InRoot): () => void {
  const { takes, forget } = followLongPress({
    find: (target, at) =>
      target instanceof Node && root.contains(target) ? find(target, at) : undefined,
    open,
  });
  for (const kind of kinds) {
    hearFirst({ root, signal }, kind, (event) => {
      if (takes(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });
  }
  return forget;
}
