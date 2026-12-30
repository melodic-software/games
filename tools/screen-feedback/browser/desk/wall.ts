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

/** Whether the listeners are still there. `document.open` takes them all away and tells nobody. */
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

/**
 * The listeners stay in the world of the tool when a tool leaves, so the next one in the same
 * document takes their place before the listeners of the page.
 */
export function openDoor(): Door {
  const known = Reflect.get(globalThis, nameOfDoor) as Door | undefined;
  // Why: an empty page has no scripts, and every new tab begins with one.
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
  // Why: what an event says stands in getters of its class, and its class takes the same names.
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
  readonly takesShortcut: (event: KeyboardEvent) => boolean;
  readonly takesKey: (event: KeyboardEvent) => boolean;
  readonly takesPointer: (event: Event) => boolean;
  readonly letsGo: (event: Event) => boolean;
  readonly signal: AbortSignal;
}

/**
 * Nothing that a person does in the tool reaches the page. This listener comes before all others,
 * because the tool starts before the page. It stops the event and gives a copy to the tool, whose
 * root is closed.
 */
export function buildWall({
  door,
  host,
  root,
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

  // Why: a key belongs to where it was pressed, also when the focus moves before it is let go.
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

  // Why: a lever that is held follows the hand, wherever the hand goes.
  let held: EventTarget | null = null;
  for (const type of ["gotpointercapture", "lostpointercapture"]) {
    root.addEventListener(
      type,
      ({ target }) => {
        held = type === "gotpointercapture" ? target : null;
      },
      { signal },
    );
  }

  function targetOf(event: Event): EventTarget | null {
    if (held && event instanceof PointerEvent) {
      return held;
    }
    if (event instanceof MouseEvent && !(event.type === "click" && event.detail === 0)) {
      return root.elementFromPoint(event.clientX, event.clientY);
    }
    return event.type === "focusout" || event.type === "blur" ? hadFocus : root.activeElement;
  }

  // Why: the event names the document. It comes also for a field of the tool that gets a new value, and then the page still has what it had.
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
    // Why: a page that keeps the focus in a dialog would take it back from the tool.
    if (event instanceof FocusEvent) {
      return event.type !== "focusin" && event.type !== "focus" && event.relatedTarget === host;
    }
    return event.type === "selectionchange"
      ? isOwnSelection(event)
      : isOfPointer(event) && takesPointer(event);
  }

  function passOn(event: Event): void {
    const target = targetOf(event) ?? root;
    if (event.type === "focusin" || event.type === "focus") {
      hadFocus = root.activeElement;
    }
    const isKept = target.dispatchEvent(copyOf(event));
    const isEscape = event instanceof KeyboardEvent && event.key === "Escape";
    // Why: Escape in the tool must not close a dialog of the page. The copy of a click opens a link or a fold already, and the click itself would do it again.
    if (!isKept || isEscape || event.type === "click") {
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
