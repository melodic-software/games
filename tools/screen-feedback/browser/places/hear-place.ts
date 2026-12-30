import type { Place } from "../place.ts";

const name = "screenFeedback";

/** Takes what the page says about its place, whenever that is, and gives back what stops its world. */
export function hearPlace(): (isHeld: boolean) => void {
  // Why: a page can put its own function in place of this one later.
  const { reportError } = globalThis;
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
  return (isWanted) => {
    if (isWanted !== isHeld) {
      isHeld = isWanted;
      (isHeld ? hold : goOn)();
    }
  };
}
