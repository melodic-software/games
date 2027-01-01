import { isControl } from "../core/controls.ts";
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
  "controls.screenshot",
  "controls.place",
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
  details: readonly DetailName[] = detailNames,
): readonly SettingName[] => [...settingsOfKernel, ...details, ...slices.flatMap(settingsIn)];
