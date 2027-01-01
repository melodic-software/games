import type { Setting, Values } from "@melodic-software/tuning-values/value.ts";

import type { PageState } from "../../core/details.ts";
import type { Point } from "../../core/shapes.ts";
import type { Feedback, ListOfPage } from "../adapter.ts";
import {
  checkedDrawing,
  checkedLists,
  checkedState,
  checkedValues,
  type DrawnThing,
} from "./check-handed-over.ts";
import { handedOver } from "./handed-over.ts";

type OfferedPart = "state" | "values" | "lists" | "screenshot";
interface ObjectNamed {
  readonly name: string;
  readonly place: string | undefined;
}
export interface ObjectsHere {
  hitTest(point: Point): DrawnThing | undefined;
  getByName(object: ObjectNamed): DrawnThing | undefined;
}
export interface AdapterHere {
  pause(isHeld: boolean): void;
  readonly objects: ObjectsHere;
  offers(part: OfferedPart): boolean;
  readState(): PageState | undefined;
  restoreState(now: PageState["now"]): Promise<void>;
  values(): Values | undefined;
  setValue(id: string, to: Setting): void;
  lists(): readonly ListOfPage[];
  act(list: string, entry: string, action: string): Promise<void>;
  screenshot(): Promise<Blob | undefined>;
  onChange(hear: () => void): void;
  connect(feedback: Feedback): void;
}
type AskedOften = "objects" | "values" | "lists";

export function hearAdapter(): AdapterHere {
  const { reportError } = globalThis;
  const adapterNow = handedOver(replaced);
  let adapter = adapterNow();
  let feedback: Feedback | undefined;
  let isHeld = false;
  let letGo: (() => void) | undefined;
  let hear = (): void => undefined;
  const changed = (): void => hear();
  let unsubscribe = attempt(() => adapter?.subscribe?.(changed));
  const faulty = new Set<AskedOften>();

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
  function askUntilFaulty<Result>(part: AskedOften, act: () => Result): Result | undefined {
    if (faulty.has(part)) {
      return undefined;
    }
    try {
      return act();
    } catch (error) {
      faulty.add(part);
      reportError(error);
      return undefined;
    }
  }

  function tellReady(): void {
    const now = feedback;
    if (now) {
      attempt(() => adapter?.onReady?.(now));
    }
  }
  function replaced(): void {
    if (isHeld) {
      goOn();
    }
    attempt(() => unsubscribe?.());
    adapter = adapterNow();
    faulty.clear();
    unsubscribe = attempt(() => adapter?.subscribe?.(changed));
    if (isHeld) {
      pause();
    }
    tellReady();
    changed();
  }
  return {
    pause(isWanted) {
      if (isWanted !== isHeld) {
        isHeld = isWanted;
        (isHeld ? pause : goOn)();
      }
    },
    objects: {
      hitTest: (point) =>
        askUntilFaulty("objects", () => checkedDrawing(adapter?.objects?.hitTest(point))),
      getByName: ({ name, place }) =>
        askUntilFaulty("objects", () =>
          checkedDrawing(
            adapter?.objects?.getByName(name, ...(place === undefined ? [] : [JSON.parse(place)])),
          ),
        ),
    },
    offers: (part) => adapter?.[part] !== undefined,
    readState: () => attempt(() => adapter?.state && checkedState(adapter.state.read())),
    async restoreState(now) {
      await adapter?.state?.restore(JSON.parse(now));
    },
    values: () =>
      askUntilFaulty("values", () => adapter?.values && checkedValues(adapter.values.read())),
    setValue: (id, to) => void attempt(() => adapter?.values?.set(id, to)),
    lists: () =>
      askUntilFaulty("lists", () => adapter?.lists && checkedLists(adapter.lists.read())) ?? [],
    async act(list, entry, action) {
      await adapter?.lists?.act(list, entry, action);
    },
    async screenshot() {
      try {
        return await adapter?.screenshot?.();
      } catch (error) {
        reportError(error);
        throw error;
      }
    },
    onChange(next) {
      hear = next;
    },
    connect(next) {
      feedback = next;
      tellReady();
    },
  };
}
