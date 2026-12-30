import type { Names } from "../core/wire.ts";
import type { Place } from "./place.ts";

declare const NAMES: Names;

// Why: a page can put its own functions in place of these later.
const { addEventListener, dispatchEvent, reportError, CustomEvent } = globalThis;
const { stringify } = JSON;
const { apply } = Reflect;
const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, "detail")?.get;
const name = "screenFeedback";

let place = Reflect.get(globalThis, name) as Place | undefined;
let isHeld = false;
let letGo: (() => void) | undefined;

function attempt<Result>(act: () => Result): Result | undefined {
  try {
    return act();
  } catch (error) {
    reportError(error);
    return undefined;
  }
}
function hold(): void {
  letGo = attempt(() => place?.hold?.());
}
function goOn(): void {
  const act = letGo;
  letGo = undefined;
  attempt(() => act?.());
}

// Why: an object of the page does not reach the world of the tool. A text does.
function tellSettings(): void {
  const detail = attempt(() => stringify(place?.settings));
  apply(dispatchEvent, globalThis, [new CustomEvent(NAMES.pageSettings, { detail })]);
}

Object.defineProperty(globalThis, name, {
  configurable: true,
  enumerable: false,
  get: () => place,
  set(next: Place | undefined) {
    if (isHeld) {
      goOn();
    }
    place = next;
    if (isHeld) {
      hold();
    }
    tellSettings();
  },
});
apply(addEventListener, globalThis, [
  NAMES.world,
  (event: Event) => {
    const asked = detailOf && apply(detailOf, event, []);
    if (asked === "settings") {
      tellSettings();
      return;
    }
    const isWanted = asked === "hold";
    if (isWanted !== isHeld) {
      isHeld = isWanted;
      (isHeld ? hold : goOn)();
    }
  },
]);
