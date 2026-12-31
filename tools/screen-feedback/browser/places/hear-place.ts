import type { Place } from "../place.ts";

const name = "screenFeedback";

export function hearPlace(): (isHeld: boolean) => void {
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
