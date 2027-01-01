import { namesOfRecorded, type RecordedName } from "../core/details.ts";
import { lookNames } from "../core/look-rules.ts";
import type { SettingName } from "../core/settings.ts";
import type { PanelSlice, Slice } from "./slice.ts";

const settingsOfKernel: readonly SettingName[] = [
  "theme",
  ...lookNames,
  "enter",
  "shortcut",
  "letters",
  "screenshots",
  "marks",
  "pause",
  "toolLock",
  "whileMarking",
];
const settingsOf = ({
  settings = [],
  inside = [],
}: Partial<PanelSlice>): readonly SettingName[] => [...settings, ...inside.flatMap(settingsOf)];

export const settingsInUse = (
  slices: readonly Slice[],
  details: readonly RecordedName[] = namesOfRecorded,
): readonly SettingName[] => [
  ...settingsOfKernel,
  ...details,
  ...slices.flatMap((one) => (typeof one === "function" ? settingsOf(one) : [])),
];
