import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import type { ControlValues } from "./controls.ts";
import type { FeedbackSettings, WindowPlacement } from "./generated/feedback-settings.ts";

type OwnValues = Required<Omit<FeedbackSettings, "$schema" | "controls" | "windows">>;
export type Values = Readonly<OwnValues & ControlValues>;
export type SettingName = keyof Values;

export const layers = ["repository", "user"] as const;
export type Layer = (typeof layers)[number];
export type Given = Readonly<Record<string, unknown>>;
export type GivenBy = Readonly<Partial<Record<Layer, Given>>>;

export interface Settings {
  readonly now: Values;
  readonly from: Readonly<Record<SettingName, Layer | "default">>;
  readonly without: Values;
  readonly windows: Readonly<Record<string, WindowPlacement>>;
}

interface About {
  readonly title: string;
  readonly description: string;
  readonly "x-group"?: string;
}
interface OneOf<Value> {
  readonly oneOf: readonly { readonly const: Value; readonly title: string }[];
}
interface Range {
  readonly minimum: number;
  readonly maximum: number;
  readonly multipleOf?: number;
  readonly "x-unit": string;
}
type Allowed = OneOf<string | boolean> | Range;
interface Choice extends About, OneOf<string | boolean> {
  readonly default: string | boolean;
}
interface Amount extends About, Range {
  readonly default: number;
  readonly multipleOf: number;
}
export type Rule = Choice | Amount;
const { $schema: _forEditors, controls, windows, ...settable } = schema.properties;
const rulesOfControls = Object.fromEntries(
  Object.entries(controls.properties).map(([control, { title, $ref }]): [string, Rule] => {
    const states = $ref === "#/$defs/partState" ? schema.$defs.partState : schema.$defs.toolState;
    const about = { title, "x-group": controls.title, default: "shown", ...states };
    return [`controls.${control}`, about];
  }),
) as Readonly<Record<keyof ControlValues, Rule>>;
const rules: Readonly<Record<SettingName, Rule>> = { ...settable, ...rulesOfControls };
const placementRules: Readonly<Record<string, Allowed>> = windows.additionalProperties.properties;
export const allRules = Object.entries(rules) as [SettingName, Rule][];

const isKnown = (name: string): name is SettingName => Object.hasOwn(rules, name);
export const allowedBy = (rule: Allowed): string =>
  "oneOf" in rule
    ? rule.oneOf.map((one) => one.const).join(", ")
    : `${rule.minimum} to ${rule.maximum}${rule.multipleOf ? ` in steps of ${rule.multipleOf}` : ""}`;

export const allowedPlaces = allowedBy(windows.additionalProperties.properties.place);

function fits(rule: Allowed, value: unknown): boolean {
  if ("oneOf" in rule) {
    return rule.oneOf.some((one) => one.const === value);
  }
  const { minimum, maximum, multipleOf } = rule;
  return (
    typeof value === "number" &&
    value >= minimum &&
    value <= maximum &&
    (multipleOf === undefined || value % multipleOf === 0)
  );
}

const hasFields = (value: unknown): value is Given =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const windowIn = (name: string): string | undefined => /^windows\.([a-z][a-z-]*)$/.exec(name)?.[1];

function mistakeInPlacement(name: string, value: unknown): string | undefined {
  if (!hasFields(value)) {
    return `"${name}" is an object with any of: ${Object.keys(placementRules).join(", ")}.`;
  }
  for (const [field, given] of Object.entries(value)) {
    const rule = placementRules[field];
    if (!rule) {
      return `"${name}" has no "${field}". It has: ${Object.keys(placementRules).join(", ")}.`;
    }
    if (!fits(rule, given)) {
      return `"${name}.${field}" cannot be ${JSON.stringify(given)}. It can be: ${allowedBy(rule)}.`;
    }
  }
  return undefined;
}

export function mistakeIn(name: string, value: unknown): string | undefined {
  if (windowIn(name)) {
    return mistakeInPlacement(name, value);
  }
  if (!isKnown(name)) {
    return `There is no setting "${name}". There are: ${Object.keys(rules).join(", ")}.`;
  }
  const rule = rules[name];
  return fits(rule, value)
    ? undefined
    : `"${name}" cannot be ${JSON.stringify(value)}. It can be: ${allowedBy(rule)}.`;
}
type Group = "controls" | "windows";
const fieldsOf = (given: Given | undefined, group: Group): Given => {
  const fields = given?.[group];
  return hasFields(fields) ? fields : {};
};
function namedIn(given: Given, group: Group): [string, unknown][] {
  const fields = given[group];
  if (fields !== undefined && !hasFields(fields)) {
    return [[group, fields]];
  }
  return Object.entries(fields ?? {}).map(([name, value]) => [`${group}.${name}`, value]);
}
function namedValues(given: Given): [string, unknown][] {
  const { $schema: _forEditors, controls: _controls, windows: _windows, ...others } = given;
  return [...Object.entries(others), ...namedIn(given, "controls"), ...namedIn(given, "windows")];
}
export const mistakesIn = (given: GivenBy): string[] =>
  layers.flatMap((layer) =>
    namedValues(given[layer] ?? {}).flatMap(([name, value]) => {
      const mistake = mistakeIn(name, value);
      return mistake ? [`${layer}: ${mistake}`] : [];
    }),
  );

export function withValue(given: Given, name: string, value: unknown): Given {
  const [, group, key = ""] = /^(controls|windows)\.(.+)$/.exec(name) ?? [];
  if (group !== "controls" && group !== "windows") {
    const { [name]: _before, ...others } = given;
    return value === undefined ? others : { ...others, [name]: value };
  }
  const { [key]: before, ...others } = fieldsOf(given, group);
  const next = hasFields(value) ? { ...(hasFields(before) && before), ...value } : value;
  return { ...given, [group]: value === undefined ? others : { ...others, [key]: next } };
}

function placementsIn(given: GivenBy): Settings["windows"] {
  const ofLayers = layers.map((layer) => fieldsOf(given[layer], "windows"));
  const names = new Set(ofLayers.flatMap(Object.keys));
  const placementOf = (window: string): WindowPlacement =>
    Object.fromEntries(
      ofLayers.flatMap(({ [window]: placement }) =>
        Object.entries(hasFields(placement) ? placement : {}).filter(([field, value]) => {
          const rule = placementRules[field];
          return rule !== undefined && fits(rule, value);
        }),
      ),
    );
  return Object.fromEntries([...names].map((name) => [name, placementOf(name)]));
}

const valuesIn = (given: Given = {}): ReadonlyMap<string, unknown> => new Map(namedValues(given));
export function resolve(given: GivenBy): Settings {
  const values = { repository: valuesIn(given.repository), user: valuesIn(given.user) };
  const lastOf = (name: SettingName, asked: readonly Layer[]): Layer | undefined =>
    asked.findLast((layer) => fits(rules[name], values[layer].get(name)));
  const all = allRules.map(([name, rule]) => {
    const saidBy = (layer: Layer | undefined): unknown =>
      layer ? values[layer].get(name) : rule.default;
    const from = lastOf(name, layers);
    const without = lastOf(name, ["repository"]);
    return { name, now: saidBy(from), from: from ?? "default", without: saidBy(without) };
  });
  const each = (pick: (one: (typeof all)[number]) => unknown): unknown =>
    Object.fromEntries(all.map((one) => [one.name, pick(one)]));
  return {
    now: each(({ now }) => now) as Values,
    from: each(({ from }) => from) as Settings["from"],
    without: each(({ without }) => without) as Values,
    windows: placementsIn(given),
  };
}

export const valuesAtStart: Values = resolve({}).now;

function readAs(rule: Allowed | undefined, text: string): unknown {
  if (rule && "oneOf" in rule) {
    return rule.oneOf.find((one) => String(one.const) === text)?.const ?? text;
  }
  const isNumber = rule !== undefined && text.trim() !== "" && !Number.isNaN(Number(text));
  return isNumber ? Number(text) : text;
}
export function readWritten(name: string, text: string): { name: string; value: unknown } {
  const [, window, field] = /^(windows\.[^.]+)\.([^.]+)$/.exec(name) ?? [];
  return window && field
    ? { name: window, value: { [field]: readAs(placementRules[field], text) } }
    : { name, value: readAs(isKnown(name) ? rules[name] : undefined, text) };
}
