import { type DetailName, detailNames } from "../core/details.ts";
import type { SettingName } from "../core/settings.ts";
import type { PanelSlice, Slice } from "./slice.ts";

const settingsOfKernel: readonly SettingName[] = [
  "textSize",
  "theme",
  "enter",
  "shortcut",
  "screenshots",
  "marks",
  "pause",
  "toolLock",
  "whileMarking",
  "mainColor",
  "pageColor",
  "border",
  "shadow",
  "corners",
  "font",
];
const settingsOf = ({
  settings = [],
  inside = [],
}: Partial<PanelSlice>): readonly SettingName[] => [...settings, ...inside.flatMap(settingsOf)];

export const settingsInUse = (
  slices: readonly Slice[],
  details: readonly DetailName[] = detailNames,
): readonly SettingName[] => [
  ...settingsOfKernel,
  ...details,
  ...slices.flatMap((one) => (typeof one === "function" ? settingsOf(one) : [])),
];
