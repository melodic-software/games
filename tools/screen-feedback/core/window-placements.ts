import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import { type Allowed, isAllowed, saysAllowed } from "./allowed.ts";
import type { WindowPlacement } from "./generated/feedback-settings.ts";
import { readAs } from "./written-value.ts";

export type Given = Readonly<Record<string, unknown>>;
export type Placements = Readonly<Record<string, WindowPlacement>>;

const { properties } = schema.properties.windows.additionalProperties;
const rules: Readonly<Record<string, Allowed>> = properties;
const fields = Object.keys(rules).join(", ");
export const allowedPositions = saysAllowed(properties.position);

export const isRecord = (found: unknown): found is Given =>
  typeof found === "object" && found !== null && !Array.isArray(found);
export const windowIn = (name: string): string | undefined =>
  /^windows\.([a-z][a-z-]*)$/.exec(name)?.[1];
const windowsOf = (given: Given | undefined): Given =>
  isRecord(given?.windows) ? given.windows : {};

export function mistakeInPlacement(name: string, value: unknown): string | undefined {
  if (!isRecord(value)) {
    return `"${name}" is an object with any of: ${fields}.`;
  }
  for (const [field, given] of Object.entries(value)) {
    const rule = rules[field];
    if (!rule) {
      return `"${name}" has no "${field}". It has: ${fields}.`;
    }
    if (!isAllowed(rule, given)) {
      return `"${name}.${field}" cannot be ${JSON.stringify(given)}. It can be: ${saysAllowed(rule)}.`;
    }
  }
  return undefined;
}

export const windowsNamedIn = (given: Given | undefined): string[] => Object.keys(windowsOf(given));
export const namedPlacements = (given: Given): [string, unknown][] =>
  Object.entries(windowsOf(given)).map(([window, placement]) => [`windows.${window}`, placement]);

export function withPlacement(given: Given, window: string, value: unknown): Given {
  const { [window]: before, ...others } = windowsOf(given);
  const next = { ...(isRecord(before) && before), ...(isRecord(value) && value) };
  return { ...given, windows: value === undefined ? others : { ...others, [window]: next } };
}

export function placementsIn(ofLayers: readonly (Given | undefined)[]): Placements {
  const all = ofLayers.flatMap((given) => Object.entries(windowsOf(given)));
  const placements = new Map<string, WindowPlacement>();
  for (const [window, placement] of all) {
    const right = Object.entries(isRecord(placement) ? placement : {}).filter(
      ([field, value]) => rules[field] !== undefined && isAllowed(rules[field], value),
    );
    placements.set(window, { ...placements.get(window), ...Object.fromEntries(right) });
  }
  return Object.fromEntries(placements);
}

export function readPlacement(
  name: string,
  text: string,
): { name: string; value: Given } | undefined {
  const [, window, field] = /^(windows\.[^.]+)\.([^.]+)$/.exec(name) ?? [];
  return window && field
    ? { name: window, value: { [field]: readAs(rules[field], text) } }
    : undefined;
}
