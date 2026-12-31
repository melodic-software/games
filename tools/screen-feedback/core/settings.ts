import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import type { FeedbackSettings } from "./generated/feedback-settings.ts";

export type Values = Readonly<Required<Omit<FeedbackSettings, "$schema">>>;
export type SettingName = keyof Values;

export const layers = ["repository", "user"] as const;
export type Layer = (typeof layers)[number];
export type Given = Readonly<Record<string, unknown>>;
export type GivenBy = Readonly<Partial<Record<Layer, Given>>>;

export interface Settings {
  readonly now: Values;
  readonly from: Readonly<Record<SettingName, Layer | "default">>;
  readonly without: Values;
}

interface About {
  readonly title: string;
  readonly description: string;
  readonly "x-group"?: string;
}
interface Choice extends About {
  readonly default: string | boolean;
  readonly oneOf: readonly { readonly const: string | boolean; readonly title: string }[];
}
interface Amount extends About {
  readonly default: number;
  readonly minimum: number;
  readonly maximum: number;
  readonly multipleOf: number;
  readonly "x-unit": string;
}
export type Rule = Choice | Amount;
const { $schema: _forEditors, ...settable } = schema.properties;
const rules: Readonly<Record<SettingName, Rule>> = settable;
export const allRules = Object.entries(rules) as [SettingName, Rule][];

const isKnown = (name: string): name is SettingName => Object.hasOwn(rules, name);
export const allowedBy = (rule: Rule): string =>
  "oneOf" in rule
    ? rule.oneOf.map((one) => one.const).join(", ")
    : `${rule.minimum} to ${rule.maximum} in steps of ${rule.multipleOf}`;

function fits(rule: Rule, value: unknown): boolean {
  if ("oneOf" in rule) {
    return rule.oneOf.some((one) => one.const === value);
  }
  const { minimum, maximum, multipleOf } = rule;
  return (
    typeof value === "number" && value >= minimum && value <= maximum && value % multipleOf === 0
  );
}

export function mistakeIn(name: string, value: unknown): string | undefined {
  if (!isKnown(name)) {
    return `There is no setting "${name}". There are: ${Object.keys(rules).join(", ")}.`;
  }
  const rule = rules[name];
  return fits(rule, value)
    ? undefined
    : `"${name}" cannot be ${JSON.stringify(value)}. It can be: ${allowedBy(rule)}.`;
}
export const mistakesIn = (given: GivenBy): string[] =>
  layers.flatMap((layer) =>
    Object.entries(given[layer] ?? {}).flatMap(([name, value]) => {
      const mistake = name === "$schema" ? undefined : mistakeIn(name, value);
      return mistake ? [`${layer}: ${mistake}`] : [];
    }),
  );

export function resolve(given: GivenBy): Settings {
  const lastOf = (name: SettingName, asked: readonly Layer[]): Layer | undefined =>
    asked.findLast((layer) => fits(rules[name], given[layer]?.[name]));
  const all = allRules.map(([name, rule]) => {
    const saidBy = (layer: Layer | undefined): unknown =>
      layer ? given[layer]?.[name] : rule.default;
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
  };
}

export const valuesAtStart: Values = resolve({}).now;

export function readWritten(name: string, text: string): unknown {
  const rule = isKnown(name) ? rules[name] : undefined;
  if (rule && "oneOf" in rule) {
    return rule.oneOf.find((one) => String(one.const) === text)?.const ?? text;
  }
  const isNumber = rule && text.trim() !== "";
  return isNumber && !Number.isNaN(Number(text)) ? Number(text) : text;
}
