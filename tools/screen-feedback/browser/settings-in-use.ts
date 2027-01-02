import { isControl } from "../core/controls.ts";
import { namesOfRecorded, type RecordedName } from "../core/details.ts";
import { lookNames } from "../core/look-rules.ts";
import type { SettingName } from "../core/settings.ts";
import type { PanelSlice, Slice } from "./slice.ts";

const settingsOfPictures: readonly SettingName[] = ["screenshots", "controls.screenshot"];
const settingsOfKernel: readonly SettingName[] = [
  "theme",
  ...lookNames,
  "enter",
  "shortcut",
  "singleKeyShortcuts",
  "screenshots",
  "marks",
  "pause",
  "toolLock",
  "whileMarking",
  "controls.screenshot",
  "controls.position",
  "controls.details",
];
const settingsOf = ({
  settings = [],
  inside = [],
}: Partial<PanelSlice>): readonly SettingName[] => [...settings, ...inside.flatMap(settingsOf)];
function settingsIn(one: Slice): readonly SettingName[] {
  if ("draw" in one) {
    return isControl(one.name) ? [`controls.${one.name}`] : [];
  }
  return settingsOf(one);
}

export const settingsInUse = (
  slices: readonly Slice[],
  details: readonly RecordedName[] = namesOfRecorded,
  takesPictures = true,
): readonly SettingName[] =>
  [...settingsOfKernel, ...details, ...slices.flatMap(settingsIn)].filter(
    (name) => takesPictures || !settingsOfPictures.includes(name),
  );
