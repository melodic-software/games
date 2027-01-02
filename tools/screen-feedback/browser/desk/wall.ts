import { passiveEvents } from "../passive-events.ts";
import { longestDoubleTapMilliseconds } from "../second-tap.ts";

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
const onlyStopped: readonly string[] = [
  ...passiveEvents,
  "textInput",
  "selectionchange",
  "pointerover",
  "pointerout",
  "pointerenter",
  "mouseover",
  "mouseout",
  "mouseenter",
  "mouseleave",
];
const pointerLeaves = "pointerleave";
const nameOfDoor = "screenFeedbackDoor";
export interface Door {
  readonly isLate: boolean;
  readonly types: Set<string>;
  pressedInTool?: Set<string>;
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
  for (const type of [...typed, ...pointed, pointerLeaves, ...onlyStopped, nameOfDoor].filter(
    (one) => !door.types.has(one),
  )) {
    door.types.add(type);
    addEventListener(type, (event) => door.guard?.(event), {
      capture: true,
      passive: passiveEvents.includes(type),
    });
  }
  return door;
}

const isOfPointer = ({ type }: Event): boolean =>
  (pointed as readonly string[]).includes(type) || passiveEvents.includes(type);

const makesWebKitAct: readonly string[] = ["charCode", "keyIdentifier"];
const leftOut: readonly string[] = ["view", "relatedTarget", ...makesWebKitAct];

function copyOf(event: Event): Event {
  const about = { bubbles: event.bubbles, cancelable: event.cancelable, composed: false };
  const kind = event.constructor as new (type: string, about: object) => Event;
  const given: Record<string, unknown> = {};
  for (
    let at = Object.getPrototypeOf(event);
    at !== Event.prototype;
    at = Object.getPrototypeOf(at)
  ) {
    for (const [name, { get }] of Object.entries(Object.getOwnPropertyDescriptors(at))) {
      if (get && !leftOut.includes(name)) {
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

const pressing: readonly string[] = [
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "click",
  "dblclick",
];
export const mostPixelsBetweenClicks = 5;
interface Pressed {
  readonly control: Element | null;
  readonly uniqueName?: string | undefined;
}
const noPress = {
  at: Number.NEGATIVE_INFINITY,
  x: 0,
  y: 0,
  isInTool: true,
  isMisplaced: false,
  pressed: undefined as Pressed | undefined,
};
const controlAt = (target: EventTarget | null): Element | null =>
  target instanceof Element ? (target.closest("button") ?? target) : null;
const namedBy = (target: EventTarget): HTMLElement | null =>
  (target instanceof Element && target.closest("label")?.control) || null;
function isToggle(target: EventTarget): boolean {
  const control = namedBy(target) ?? target;
  return control instanceof HTMLInputElement && ["checkbox", "radio"].includes(control.type);
}
const nameOf = (control: Element): string => control.ariaLabel ?? control.textContent;
const isSameControl = (one: Pressed, other: Pressed): boolean =>
  one.control === other.control ||
  (one.uniqueName !== undefined && one.uniqueName === other.uniqueName);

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
  readonly sharesKeys?: boolean | undefined;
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
  sharesKeys = false,
  signal,
}: Given) {
  door.pressedInTool ??= new Set();
  const { pressedInTool } = door;
  const leaving = new Set<string>();
  let lastPress = noPress;
  let firstPressedInTool: Pressed = { control: null };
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

  let clickedByLabel: HTMLElement | null = null;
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

  root.addEventListener(
    "focus",
    () => {
      hadFocus = root.activeElement;
    },
    { capture: true, signal },
  );

  function targetOf(event: Event): EventTarget | null {
    if (event.type === pointerLeaves) {
      return root;
    }
    if (held?.isConnected && event instanceof PointerEvent) {
      return held;
    }
    if (event instanceof MouseEvent && !(event.type === "click" && event.detail === 0)) {
      return root.elementFromPoint(event.clientX, event.clientY);
    }
    if (event.type === "click" && clickedByLabel) {
      return clickedByLabel;
    }
    return event.type === "focusout" || event.type === "blur" ? hadFocus : root.activeElement;
  }

  function pressedAt(target: EventTarget | null): Pressed {
    const control = controlAt(target);
    if (!control) {
      return { control };
    }
    const name = nameOf(control);
    const sharing = [...root.querySelectorAll("button")].filter(
      (one) => one !== control && nameOf(one) === name && one.checkVisibility(),
    );
    return { control, uniqueName: sharing.length === 0 ? name : undefined };
  }
  function notePress(event: PointerEvent, isInside: boolean): void {
    const { timeStamp: at, clientX: x, clientY: y } = event;
    const isRepeated =
      at - lastPress.at < longestDoubleTapMilliseconds &&
      Math.hypot(x - lastPress.x, y - lastPress.y) < mostPixelsBetweenClicks;
    const pressedInTool = pressedAt(isInside ? targetOf(event) : null);
    firstPressedInTool = isRepeated ? firstPressedInTool : pressedInTool;
    const isMisplaced = !isSameControl(pressedInTool, firstPressedInTool);
    lastPress = { at, x, y, isInTool: isInside, isMisplaced, pressed: pressedInTool };
  }
  function endsOnAnotherKey(click: Event): boolean {
    const target = targetOf(click);
    const key = target instanceof Element ? target.closest("button") : null;
    return (
      key !== null &&
      lastPress.pressed !== undefined &&
      !isSameControl(pressedAt(key), lastPress.pressed)
    );
  }
  function noteBeginning(event: Event, isInside: boolean): void {
    if (["pointerdown", "keydown"].includes(event.type)) {
      clickedByLabel = null;
    }
    if (event instanceof PointerEvent && event.type === "pointerdown") {
      notePress(event, isInside);
    } else if (event instanceof KeyboardEvent && event.type === "keydown" && !event.repeat) {
      lastPress = noPress;
    }
  }
  function isPressMeantElsewhere(event: Event, isInside: boolean): boolean {
    const isByMouse = event instanceof MouseEvent && pressing.includes(event.type);
    const isClick = event.type === "click";
    if (!isByMouse || (isClick && event.detail === 0)) {
      return false;
    }
    return (
      lastPress.isMisplaced ||
      (isInside && (!lastPress.isInTool || (isClick && endsOnAnotherKey(event))))
    );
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
    if (event.type === "click" && isToggle(target)) {
      const named = namedBy(target);
      clickedByLabel = named === target ? null : named;
      return;
    }
    const isKept = target.dispatchEvent(copyOf(event));
    const isEscape = event instanceof KeyboardEvent && event.key === "Escape";
    const isDoneByCopy = event.type === "click";
    if (!isKept || isEscape || isDoneByCopy) {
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

  function takeAway(event: Event): void {
    event.stopImmediatePropagation();
    if (event.type !== "pointerdown") {
      event.preventDefault();
    }
  }
  function takeIn(event: Event, isInside: boolean): void {
    const isShared =
      sharesKeys && isInside && event.type === "keydown" && host.dataset["focus"] !== "writing";
    if (!isShared) {
      event.stopImmediatePropagation();
    }
    if (isInside && !onlyStopped.includes(event.type)) {
      passOn(event);
    }
    if (isShared && event.defaultPrevented) {
      event.stopImmediatePropagation();
    }
  }
  function guard(event: Event): void {
    if (!event.isTrusted) {
      return;
    }
    if (event instanceof KeyboardEvent && takesFirst(event)) {
      pressedInTool.add(event.code);
      takeAway(event);
      return;
    }
    const isInside = event.composedPath().includes(host) && !letsGo(event);
    noteLeaving(event);
    noteBeginning(event, isInside);
    if (isPressMeantElsewhere(event, isInside)) {
      takeAway(event);
      return;
    }
    if (isForTool(event, isInside)) {
      takeIn(event, isInside);
    }
  }
  door.guard = guard;
  signal.addEventListener("abort", () => {
    door.guard = undefined;
  });
  return { isLeaving: (): boolean => leaving.size > 0 };
}
