const typed = [
  "keydown",
  "keypress",
  "keyup",
  "beforeinput",
  "input",
  "paste",
  "copy",
  "cut",
  "compositionstart",
  "compositionupdate",
  "compositionend",
  "focusin",
  "focusout",
  "focus",
  "blur",
] as const;
const pointed = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "mousedown",
  "mousemove",
  "mouseup",
  "click",
  "dblclick",
  "auxclick",
  "contextmenu",
  "dragenter",
  "dragover",
  "dragleave",
  "drop",
] as const;
const scrolling: readonly string[] = ["wheel", "touchstart", "touchmove", "touchend"];
const onlyStopped: readonly string[] = [
  ...scrolling,
  "textInput",
  "selectionchange",
  "pointerover",
  "pointerout",
  "pointerenter",
  "pointerleave",
  "mouseover",
  "mouseout",
  "mouseenter",
  "mouseleave",
];
const nameOfDoor = "screenFeedbackDoor";
export interface Door {
  readonly isLate: boolean;
  readonly types: Set<string>;
  guard?: ((event: Event) => void) | undefined;
}

export function isStanding(door: Door): boolean {
  const { guard } = door;
  let isHeard = false;
  door.guard = () => {
    isHeard = true;
  };
  dispatchEvent(new Event(nameOfDoor));
  door.guard = guard;
  return isHeard;
}

export function openDoor(): Door {
  const known = Reflect.get(globalThis, nameOfDoor) as Door | undefined;
  const isLate = document.documentElement !== null && location.href !== "about:blank";
  const door = known && isStanding(known) ? known : { isLate, types: new Set<string>() };
  Reflect.set(globalThis, nameOfDoor, door);
  for (const type of [...typed, ...pointed, ...onlyStopped, nameOfDoor].filter(
    (one) => !door.types.has(one),
  )) {
    door.types.add(type);
    addEventListener(type, (event) => door.guard?.(event), {
      capture: true,
      passive: scrolling.includes(type),
    });
  }
  return door;
}

const isOfPointer = ({ type }: Event): boolean =>
  (pointed as readonly string[]).includes(type) || scrolling.includes(type);

function copyOf(event: Event): Event {
  const about = {
    bubbles: event.bubbles,
    cancelable: event.cancelable,
    composed: false,
  };
  const kind = event.constructor as new (type: string, about: object) => Event;
  const given: Record<string, unknown> = {};
  for (
    let at = Object.getPrototypeOf(event);
    at !== Event.prototype;
    at = Object.getPrototypeOf(at)
  ) {
    for (const [name, { get }] of Object.entries(Object.getOwnPropertyDescriptors(at))) {
      if (get && name !== "view" && name !== "relatedTarget") {
        given[name] = Reflect.apply(get, event, []);
      }
    }
  }
  const more =
    event instanceof KeyboardEvent || event instanceof MouseEvent
      ? { modifierAltGraph: event.getModifierState("AltGraph") }
      : {};
  const ranges = event instanceof InputEvent ? { targetRanges: event.getTargetRanges() } : {};
  return new kind(event.type, { ...given, ...more, ...ranges, ...about });
}

function selectionNow(): readonly unknown[] {
  const now = getSelection();
  return [now?.anchorNode, now?.anchorOffset, now?.focusNode, now?.focusOffset];
}

const keysThatLeave: readonly string[] = ["Tab", "Escape"];
const pointer = "pointer";

interface Given {
  readonly door: Door;
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly takesFirst: (event: KeyboardEvent) => boolean;
  readonly takesShortcut: (event: KeyboardEvent) => boolean;
  readonly takesKey: (event: KeyboardEvent) => boolean;
  readonly takesPointer: (event: Event) => boolean;
  readonly letsGo: (event: Event) => boolean;
  readonly signal: AbortSignal;
}

export function buildWall({
  door,
  host,
  root,
  takesFirst,
  takesShortcut,
  takesKey,
  takesPointer,
  letsGo,
  signal,
}: Given) {
  const pressedInTool = new Set<string>();
  const leaving = new Set<string>();
  let hadFocus: Element | null = null;
  let selected = selectionNow();

  function belongsToTool(event: KeyboardEvent, isInside: boolean): boolean {
    const { type, code, repeat } = event;
    if (type === "keyup") {
      return pressedInTool.delete(code);
    }
    if (type === "keydown" && (!repeat || pressedInTool.has(code))) {
      const isShortcut = takesShortcut(event);
      const isTaken = isShortcut || isInside || takesKey(event);
      pressedInTool[isTaken ? "add" : "delete"](code);
      return isTaken;
    }
    return pressedInTool.has(code) || isInside;
  }

  root.addEventListener(
    "focus",
    () => {
      hadFocus = root.activeElement;
    },
    { capture: true, signal },
  );

  let held: Element | null = null;
  for (const type of ["gotpointercapture", "lostpointercapture"]) {
    root.addEventListener(
      type,
      ({ target }) => {
        held = type === "gotpointercapture" && target instanceof Element ? target : null;
      },
      { signal },
    );
  }

  function targetOf(event: Event): EventTarget | null {
    if (held?.isConnected && event instanceof PointerEvent) {
      return held;
    }
    if (event instanceof MouseEvent && !(event.type === "click" && event.detail === 0)) {
      return root.elementFromPoint(event.clientX, event.clientY);
    }
    return event.type === "focusout" || event.type === "blur" ? hadFocus : root.activeElement;
  }

  function isOwnSelection({ target }: Event): boolean {
    const before = selected;
    selected = selectionNow();
    const isSame = selected.every((part, at) => part === before[at]);
    return root.activeElement !== null || (target === document && isSame);
  }

  function isForTool(event: Event, isInside: boolean): boolean {
    if (event instanceof KeyboardEvent) {
      return belongsToTool(event, isInside);
    }
    if (isInside) {
      return true;
    }
    if (event instanceof FocusEvent) {
      return event.type !== "focusin" && event.type !== "focus" && event.relatedTarget === host;
    }
    return event.type === "selectionchange"
      ? isOwnSelection(event)
      : isOfPointer(event) && takesPointer(event);
  }

  function passOn(event: Event): void {
    const target = targetOf(event) ?? root;
    const isKept = target.dispatchEvent(copyOf(event));
    if (!isKept || (event instanceof KeyboardEvent && event.key === "Escape")) {
      event.preventDefault();
    }
  }

  function noteLeaving(event: Event): void {
    if (event instanceof KeyboardEvent) {
      const isLeaving = event.type === "keydown" && keysThatLeave.includes(event.key);
      leaving[isLeaving ? "add" : "delete"](event.code);
    } else if (event.type === "pointerdown" || event.type === "mousedown") {
      leaving.add(pointer);
    } else if (["pointerup", "pointercancel", "mouseup"].includes(event.type)) {
      leaving.delete(pointer);
    }
  }

  function guard(event: Event): void {
    if (!event.isTrusted) {
      return;
    }
    if (event instanceof KeyboardEvent && takesFirst(event)) {
      pressedInTool.add(event.code);
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const isInside = event.composedPath().includes(host) && !letsGo(event);
    noteLeaving(event);
    if (!isForTool(event, isInside)) {
      return;
    }
    event.stopImmediatePropagation();
    if (isInside && !onlyStopped.includes(event.type)) {
      passOn(event);
    }
  }
  door.guard = guard;
  signal.addEventListener("abort", () => {
    door.guard = undefined;
  });
  return {
    isLeaving: (): boolean => leaving.size > 0,
  };
}
