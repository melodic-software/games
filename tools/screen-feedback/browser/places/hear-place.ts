import type { Place, Thing, Things } from "../place.ts";

export interface PlaceHere {
  hold(isHeld: boolean): void;
  readonly things: Things;
}
interface PlaceInPage extends PlaceHere {
  picture(): Promise<Blob | undefined>;
}
const name = "screenFeedback";

function checked(thing: Thing | undefined): Thing | undefined {
  if (!thing) {
    return undefined;
  }
  const { x, y, width, height } = thing.box;
  if (typeof thing.name !== "string" || ![x, y, width, height].every(Number.isFinite)) {
    throw new TypeError("A thing of screenFeedback.things needs a name and a box in pixels.");
  }
  return { name: thing.name, box: { x, y, width, height } };
}

export function hearPlace(): PlaceInPage {
  const { reportError } = globalThis;
  let place = Reflect.get(globalThis, name) as Place | undefined;
  let isHeld = false;
  let letGo: (() => void) | undefined;
  let faulty: Place | undefined;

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
  function ask(find: (things: Things) => Thing | undefined): Thing | undefined {
    if (place === faulty) {
      return undefined;
    }
    try {
      return place?.things && checked(find(place.things));
    } catch (error) {
      faulty = place;
      reportError(error);
      return undefined;
    }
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
  return {
    hold(isWanted) {
      if (isWanted !== isHeld) {
        isHeld = isWanted;
        (isHeld ? hold : goOn)();
      }
    },
    things: {
      at: (point) => ask((things) => things.at(point)),
      find: (wanted) => ask((things) => things.find(wanted)),
    },
    async picture() {
      try {
        return await place?.picture?.();
      } catch (error) {
        reportError(error);
        throw error;
      }
    },
  };
}
