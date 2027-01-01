import { fitting, type Values } from "@melodic-software/tuning-panel";

import type { ListOfPage, ObjectOnCanvas, StateNow } from "../adapter.ts";

const copied = <One>(one: One): One => JSON.parse(JSON.stringify(one));
const areTexts = (...all: readonly unknown[]): boolean =>
  all.every((one) => typeof one === "string");

export function checkedDrawing(given: ObjectOnCanvas | undefined): ObjectOnCanvas | undefined {
  if (!given) {
    return undefined;
  }
  const { x, y, width, height } = given.box;
  if (!(areTexts(given.name) && [x, y, width, height].every(Number.isFinite))) {
    throw new TypeError("An object of screenFeedback.objects needs a name and a box in pixels.");
  }
  return { name: given.name, box: { x, y, width, height } };
}
export function checkedState({ about, now }: StateNow): StateNow {
  if (!areTexts(about) || now === undefined) {
    throw new TypeError('screenFeedback.state.read gives "about", a text, and "now".');
  }
  return copied({ about, now });
}
export function checkedValues(given: Values): Values {
  const values = copied(given);
  const mayBeShown = Object.values(values.values).every(
    (one) =>
      areTexts(one.label, one.group) &&
      [one.start, one.now].every((setting) => fitting(one, setting) !== undefined) &&
      (one.kind !== "number" || [one.min, one.max, one.step].every(Number.isFinite)),
  );
  if (!(areTexts(values.subject) && mayBeShown)) {
    throw new TypeError("screenFeedback.values.read does not fit the format values, version 1.");
  }
  return values;
}
export function checkedLists(given: readonly ListOfPage[]): readonly ListOfPage[] {
  const lists = copied(given);
  const entries = lists.flatMap((list) => list.entries);
  const all = [...lists, ...entries, ...entries.flatMap(({ actions }) => actions)];
  if (!all.every(({ id, title }) => areTexts(id, title))) {
    throw new TypeError("Each list, entry and action of screenFeedback.lists needs id and title.");
  }
  return lists;
}
