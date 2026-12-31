import { controlAt } from "./tooltip-text.ts";

interface LongPress {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
  readonly hasTooltip: (control: HTMLElement) => boolean;
  readonly open: (control: HTMLElement) => boolean;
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

export function openOnLongPress({ root, signal, hasTooltip, open }: LongPress): () => void {
  const early = { signal, capture: true };
  let press: Press | undefined;

  function forget(): void {
    clearTimeout(press?.opening);
    press = undefined;
  }
  function rest({ pointerId, clientX, clientY }: PointerEvent, control: HTMLElement): void {
    const opening = window.setTimeout(() => {
      if (press && open(control)) {
        press.isReading = true;
      } else {
        forget();
      }
    }, holdMilliseconds);
    press = {
      finger: pointerId,
      x: clientX,
      y: clientY,
      opening,
      isReading: false,
      isDown: true,
    };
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
  addEventListener(
    "pointerdown",
    ({ isPrimary }) => {
      if (isPrimary || !press?.isReading) {
        forget();
      }
    },
    early,
  );
  root.addEventListener(
    "pointerdown",
    (event) => {
      if (event instanceof PointerEvent && event.isPrimary && event.pointerType === "touch") {
        const control = controlAt(event.target);
        if (control && hasTooltip(control)) {
          rest(event, control);
        }
      }
    },
    early,
  );
  addEventListener(
    "pointermove",
    ({ pointerId, clientX, clientY }) => {
      if (press?.finger === pointerId && !press.isReading) {
        const moved = Math.hypot(clientX - press.x, clientY - press.y);
        if (moved > pixelsOfRest) {
          forget();
        }
      }
    },
    early,
  );
  addEventListener("pointerup", lift, early);
  addEventListener("pointercancel", lift, early);
  addEventListener(
    "keydown",
    () => {
      if (press && !press.isDown) {
        forget();
      }
    },
    early,
  );
  for (const kind of ["mousedown", "click"] as const) {
    addEventListener(
      kind,
      (event) => {
        const isFromKeyboard = event.detail === 0;
        if (press?.isReading && !isFromKeyboard) {
          swallow(event);
        }
      },
      early,
    );
  }
  addEventListener(
    "contextmenu",
    (event) => {
      if (press) {
        swallow(event);
      }
    },
    early,
  );
  return forget;
}
