import type { Adapter, DrawnObjects, ObjectOnCanvas } from "../adapter.ts";

export interface AdapterHere {
  pause(isHeld: boolean): void;
  readonly objects: DrawnObjects;
}
interface AdapterInPage extends AdapterHere {
  screenshot(): Promise<Blob | undefined>;
}
const name = "screenFeedback";

function checked(thing: ObjectOnCanvas | undefined): ObjectOnCanvas | undefined {
  if (!thing) {
    return undefined;
  }
  const { x, y, width, height } = thing.box;
  if (typeof thing.name !== "string" || ![x, y, width, height].every(Number.isFinite)) {
    throw new TypeError("An object of screenFeedback.objects needs a name and a box in pixels.");
  }
  return { name: thing.name, box: { x, y, width, height } };
}

export function hearAdapter(): AdapterInPage {
  const { reportError } = globalThis;
  let adapter = Reflect.get(globalThis, name) as Adapter | undefined;
  let isHeld = false;
  let letGo: (() => void) | undefined;
  let faulty: Adapter | undefined;

  function attempt<Result>(act: () => Result): Result | undefined {
    try {
      return act();
    } catch (error) {
      reportError(error);
      return undefined;
    }
  }
  function pause(): void {
    letGo = attempt(() => adapter?.pause?.());
  }
  function goOn(): void {
    const act = letGo;
    letGo = undefined;
    attempt(() => act?.());
  }
  function ask(
    find: (things: DrawnObjects) => ObjectOnCanvas | undefined,
  ): ObjectOnCanvas | undefined {
    if (adapter === faulty) {
      return undefined;
    }
    try {
      return adapter?.objects && checked(find(adapter.objects));
    } catch (error) {
      faulty = adapter;
      reportError(error);
      return undefined;
    }
  }

  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: false,
    get: () => adapter,
    set(next: Adapter | undefined) {
      if (isHeld) {
        goOn();
      }
      adapter = next;
      if (isHeld) {
        pause();
      }
    },
  });
  return {
    pause(isWanted) {
      if (isWanted !== isHeld) {
        isHeld = isWanted;
        (isHeld ? pause : goOn)();
      }
    },
    objects: {
      hitTest: (point) => ask((things) => things.hitTest(point)),
      getByName: (wanted) => ask((things) => things.getByName(wanted)),
    },
    async screenshot() {
      try {
        return await adapter?.screenshot?.();
      } catch (error) {
        reportError(error);
        throw error;
      }
    },
  };
}
