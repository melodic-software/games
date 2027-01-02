import { timeNow } from "../../core/annotation.ts";
import type { FramesAround } from "../../core/frames.ts";
import { type Breadcrumb, type Located, recordedBreadcrumb } from "../../core/recent.ts";
import { distance, type Point } from "../../core/shapes.ts";
import { describeActedOn } from "./describe.ts";
import { isPrivate } from "./private.ts";
import { pressed } from "./things.ts";

const control = `${pressed}, input, select, textarea, label, [role=tab], [role=option], [role=checkbox], [role=radio], [role=switch], [role^=menuitem]`;
const chosen =
  "select, input:is([type=range i], [type=color i], [type=file i], [type=date i], [type=time i], [type=month i], [type=week i], [type=datetime-local i])";
const ticked = "input:is([type=checkbox i], [type=radio i])";
const keysOfNoUse = /^(?:Shift|Control|Alt|Meta|AltGraph|CapsLock|Dead|Process|Unidentified)$/;
const keysToldInField = /^(?:Enter|Escape|Tab)$/;
const leastPixelsOfDrag = 10;
const mostLettersOfOption = 80;

type WithoutTime<One> = One extends Breadcrumb ? Omit<One, "at"> : never;
type Done = WithoutTime<Breadcrumb>;

const elementOf = (event: Event): Element | undefined => {
  const [first] = event.composedPath();
  return first instanceof Element ? first : undefined;
};
const controlAround = (element: Element): Element | null => {
  const { host } = element.getRootNode() as Partial<ShadowRoot>;
  return element.closest(control) ?? (host ? controlAround(host) : null);
};
const thingOf = (element: Element): Element =>
  controlAround(element) ?? element.closest("svg") ?? element;
const isWritten = (element: Element): boolean =>
  (element.matches("input, textarea") && !element.matches(`${chosen}, ${ticked}`)) ||
  (element instanceof HTMLElement && element.isContentEditable);
const pointOf = ({ clientX: x, clientY: y }: MouseEvent): Point => ({ x, y });

function keyIn(event: KeyboardEvent): string | undefined {
  const { key, ctrlKey, metaKey, altKey, shiftKey, repeat, isComposing } = event;
  if (repeat || isComposing || keysOfNoUse.test(key)) {
    return undefined;
  }
  const isLetter = [...key].length === 1;
  const isChord = (ctrlKey || metaKey) && !event.getModifierState("AltGraph");
  const element = elementOf(event);
  if (!isChord && element && isWritten(element) && !keysToldInField.test(key)) {
    return undefined;
  }
  if (isLetter && !isChord) {
    return key === " " ? "Space" : "character";
  }
  const held = { Ctrl: ctrlKey, Meta: metaKey, Alt: altKey, Shift: shiftKey };
  const names = Object.entries(held).flatMap(([name, isHeld]) => (isHeld ? [name] : []));
  return [...names, isLetter ? key.toUpperCase() : key].join("+");
}

function optionOf(element: Element): string | undefined {
  const [option] = element instanceof HTMLSelectElement ? element.selectedOptions : [];
  return option && !isPrivate(option)
    ? option.label.replaceAll(/\s+/g, " ").trim().slice(0, mostLettersOfOption)
    : undefined;
}

interface Given {
  readonly tell: (breadcrumb: Breadcrumb) => void;
  readonly typedNow: () => readonly string[];
  readonly frames: () => FramesAround | undefined;
  readonly signal: AbortSignal;
}
export function watchBreadcrumbs({ tell, typedNow, frames, signal }: Given): void {
  let last = "";
  let start: { readonly element: Element; readonly point: Point } | undefined;
  let wasDragged = false;
  let typedIn: Element | undefined;

  function located(element: Element, point?: Point): Located {
    const scope = frames();
    return { ...describeActedOn(element, point), ...(scope && { scope }) };
  }
  function done(what: Done, isEachTold = true): void {
    const same = JSON.stringify(what);
    if (isEachTold || same !== last) {
      tell(recordedBreadcrumb({ at: timeNow(), ...what } as Breadcrumb, typedNow()));
    }
    last = same;
    typedIn = undefined;
  }
  function finishDrag({ element, point }: NonNullable<typeof start>, end: Point): void {
    const over = document.elementFromPoint(end.x, end.y);
    if (over) {
      const on = located(thingOf(element), point);
      done({ action: "drag", on, to: located(thingOf(over), end) });
    }
  }

  const hear = <Type extends keyof WindowEventMap>(
    type: Type,
    act: (event: WindowEventMap[Type]) => void,
  ): void =>
    addEventListener(type, (event) => event.isTrusted && act(event), {
      capture: true,
      passive: true,
      signal,
    });
  hear("pointerdown", (event) => {
    const element = elementOf(event);
    wasDragged = false;
    start = event.isPrimary && element ? { element, point: pointOf(event) } : undefined;
  });
  hear("pointerup", (event) => {
    const isFar = start && distance(start.point, pointOf(event)) >= leastPixelsOfDrag;
    const isSelecting = getSelection()?.isCollapsed === false;
    if (start && isFar && !isSelecting && !start.element.matches("input, textarea, select")) {
      finishDrag(start, pointOf(event));
      wasDragged = true;
    }
  });
  hear("dragend", (event) => start && finishDrag(start, pointOf(event)));
  hear("click", (event) => {
    const element = elementOf(event);
    const thing = element && thingOf(element);
    const isPassedOn = thing instanceof HTMLLabelElement && thing.control !== null;
    if (thing && !isPassedOn && !wasDragged) {
      const isByPointer = event.detail > 0;
      const on = located(thing, isByPointer ? pointOf(event) : undefined);
      done({ action: "click", on });
    }
  });
  hear("input", (event) => {
    const element = elementOf(event);
    if (element && element !== typedIn && isWritten(element)) {
      done({ action: "type", on: located(element) }, false);
      typedIn = element;
    }
  });
  hear("change", (event) => {
    const element = elementOf(event);
    if (element?.matches(chosen)) {
      const option = optionOf(element);
      const on = located(element);
      done({ action: "choose", on, ...(option !== undefined && { option }) });
    }
  });
  hear("keydown", (event) => {
    const key = keyIn(event);
    if (key !== undefined) {
      done({ action: "key", key }, false);
    }
  });
}
