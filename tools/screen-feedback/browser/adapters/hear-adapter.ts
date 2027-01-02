import type { Setting, Values } from "@melodic-software/tuning-values/value.ts";

import type { PageState } from "../../core/details.ts";
import type { Point } from "../../core/shapes.ts";
import type { Adapter, DrawnObjects, Feedback, ListOfPage } from "../adapter.ts";
import {
  checkedDrawing,
  checkedLists,
  checkedState,
  checkedValues,
  type DrawnThing,
} from "./check-handed-over.ts";
import { handedOver } from "./handed-over.ts";
import { type OpenPart, openPart } from "./open-part.ts";

type OfferedPart = "state" | "values" | "lists" | "screenshot";
interface ObjectNamed {
  readonly name: string;
  readonly anchor: string | undefined;
}
export interface ObjectsHere {
  hitTest(point: Point): DrawnThing | undefined;
  getByName(object: ObjectNamed): DrawnThing | undefined;
  show(object: ObjectNamed): Promise<void>;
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
type Drawing = Parameters<typeof checkedDrawing>[0];
type Wanted = Parameters<DrawnObjects["getByName"]>;
const wantedBy = ({ name, anchor }: ObjectNamed): Wanted =>
  anchor === undefined ? [name] : [name, JSON.parse(anchor)];

export function hearAdapter(): AdapterHere {
  const open = new Map<Adapter, OpenPart>();
  const partOfList = new Map<string, OpenPart>();
  let feedback: Feedback | undefined;
  let isHeld = false;
  let hear = (): void => undefined;
  const changed = (): void => hear();

  const handedOverNow = handedOver({
    added(adapter) {
      const part = openPart(adapter, changed);
      open.set(adapter, part);
      if (isHeld) {
        part.pause();
      }
      if (feedback) {
        part.tellReady(feedback);
      }
      changed();
    },
    removed(adapter) {
      open.get(adapter)?.close();
      open.delete(adapter);
      changed();
    },
  });
  const parts = (): readonly OpenPart[] => handedOverNow().flatMap((one) => open.get(one) ?? []);
  const partWith = (kind: OfferedPart): OpenPart | undefined =>
    parts().find(({ adapter }) => adapter[kind] !== undefined);

  function firstWith(find: (among: DrawnObjects) => Drawing) {
    for (const { adapter, askUntilFaulty } of parts()) {
      const { objects } = adapter;
      const drawn = askUntilFaulty("objects", () => objects && checkedDrawing(find(objects)));
      if (drawn) {
        return { objects, drawn };
      }
    }
    return undefined;
  }
  function listsOf(part: OpenPart): readonly ListOfPage[] {
    const lists = checkedLists(part.adapter.lists?.read() ?? []);
    const taken = lists.find(({ id }) => partOfList.has(id));
    if (taken) {
      throw new TypeError(`Two parts of this page hand over a list with the id "${taken.id}".`);
    }
    for (const { id } of lists) {
      partOfList.set(id, part);
    }
    return lists;
  }
  return {
    pause(isWanted) {
      if (isWanted !== isHeld) {
        isHeld = isWanted;
        for (const part of parts()) {
          part[isHeld ? "pause" : "goOn"]();
        }
      }
    },
    objects: {
      hitTest: (point) => firstWith((objects) => objects.hitTest(point))?.drawn,
      getByName: (object) => firstWith((objects) => objects.getByName(...wantedBy(object)))?.drawn,
      async show(object) {
        const wanted = wantedBy(object);
        try {
          await firstWith((objects) => objects.getByName(...wanted))?.objects?.show?.(...wanted);
        } catch (error) {
          reportError(error);
        }
      },
    },
    offers: (kind) => partWith(kind) !== undefined,
    readState() {
      const part = partWith("state");
      return part?.attempt(() => part.adapter.state && checkedState(part.adapter.state.read()));
    },
    async restoreState(now) {
      await partWith("state")?.adapter.state?.restore(JSON.parse(now));
    },
    values() {
      const part = partWith("values");
      return part?.askUntilFaulty(
        "values",
        () => part.adapter.values && checkedValues(part.adapter.values.read()),
      );
    },
    setValue(id, to) {
      const part = partWith("values");
      part?.attempt(() => part.adapter.values?.set(id, to));
    },
    lists() {
      partOfList.clear();
      return parts().flatMap((part) => part.askUntilFaulty("lists", () => listsOf(part)) ?? []);
    },
    async act(list, entry, action) {
      const part = partOfList.get(list) ?? partWith("lists");
      await part?.adapter.lists?.act(list, entry, action);
    },
    async screenshot() {
      try {
        return await partWith("screenshot")?.adapter.screenshot?.();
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
      for (const part of parts()) {
        part.tellReady(next);
      }
    },
  };
}
