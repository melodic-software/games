import { hearFirst } from "./hear-first.ts";

interface LongPress {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
  readonly find: (target: EventTarget | null) => HTMLElement | undefined;
  readonly open: (found: HTMLElement, at: { readonly x: number; readonly y: number }) => boolean;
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
const pixelsOfRest = 10;

function swallow(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

export function openOnLongPress({ root, signal, find, open }: LongPress): () => void {
  const places = { root, signal };
  let press: Press | undefined;

  function forget(): void {
    clearTimeout(press?.opening);
    press = undefined;
  }
  function rest({ pointerId, clientX: x, clientY: y }: PointerEvent, found: HTMLElement): void {
    const opening = window.setTimeout(() => {
      if (press && open(found, { x, y })) {
        press.isReading = true;
      } else {
        forget();
      }
    }, holdMilliseconds);
    press = { finger: pointerId, x, y, opening, isReading: false, isDown: true };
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
  hearFirst(places, "pointerdown", ({ isPrimary }) => {
    if (isPrimary || !press?.isReading) {
      forget();
    }
  });
  root.addEventListener(
    "pointerdown",
    (event) => {
      if (event instanceof PointerEvent && event.isPrimary && event.pointerType === "touch") {
        const found = find(event.target);
        if (found) {
          rest(event, found);
        }
      }
    },
    { signal, capture: true },
  );
  hearFirst(places, "pointermove", ({ pointerId, clientX, clientY }) => {
    if (press?.finger === pointerId && !press.isReading) {
      const moved = Math.hypot(clientX - press.x, clientY - press.y);
      if (moved > pixelsOfRest) {
        forget();
      }
    }
  });
  hearFirst(places, "pointerup", lift);
  hearFirst(places, "pointercancel", lift);
  hearFirst(places, "keydown", () => {
    if (press && !press.isDown) {
      forget();
    }
  });
  for (const kind of ["mousedown", "click"] as const) {
    hearFirst(places, kind, (event) => {
      const isFromKeyboard = event.detail === 0;
      if (press?.isReading && !isFromKeyboard) {
        swallow(event);
      }
    });
  }
  hearFirst(places, "contextmenu", (event) => {
    if (press) {
      swallow(event);
    }
  });
  return forget;
}
