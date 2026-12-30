import type { Names } from "../core/wire.ts";
import type { Place } from "./place.ts";

declare const NAMES: Names;

// Why: a page can put its own functions in place of these later.
const { addEventListener, reportError } = globalThis;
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
  },
});
apply(addEventListener, globalThis, [
  NAMES.world,
  (event: Event) => {
    const isWanted = detailOf !== undefined && apply(detailOf, event, []) === "hold";
    if (isWanted !== isHeld) {
      isHeld = isWanted;
      (isHeld ? hold : goOn)();
    }
  },
]);
