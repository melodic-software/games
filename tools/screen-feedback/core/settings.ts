import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import type { FeedbackSettings } from "./generated/feedback-settings.ts";
import {
  isColor,
  isLook,
  type Look,
  lookNames,
  lookRules,
  optionCalled,
  type Rule,
  rulesOfLook,
} from "./look-rules.ts";
import { type LookValues, type OnlyNamed, readyMade, type Theme } from "./ready-made.ts";

export type Values = Readonly<Required<Omit<OnlyNamed<FeedbackSettings>, "$schema">>>;
export type SettingName = keyof Values;

export const layers = ["repository", "user"] as const;
export type Layer = (typeof layers)[number];
export type Given = Readonly<Record<string, unknown>>;
export type GivenBy = Readonly<Partial<Record<Layer, Given>>>;
export interface OwnTheme extends Theme {
  readonly from: Layer;
}
export interface ThemeOnShelf extends Theme {
  readonly from: Layer | "tool";
}
export interface Said {
  readonly given: GivenBy;
  readonly themes: readonly OwnTheme[];
}

export interface Settings {
  readonly now: Values;
  readonly from: Readonly<Record<SettingName, Layer | "default" | "theme">>;
  readonly without: Values;
  readonly themes: readonly ThemeOnShelf[];
}

type Named = Pick<Theme, "name">;

const { $schema: _forEditors, ...ofTool } = schema.properties;
const rules: Readonly<Record<SettingName, Rule>> = { ...ofTool, ...rulesOfLook };
export const allRules = Object.entries(rules) as [SettingName, Rule][];

const isKnown = (name: string): name is SettingName => Object.hasOwn(rules, name);
export const isRecord = (found: unknown): found is Given =>
  typeof found === "object" && found !== null && !Array.isArray(found);

export function withChanges(given: Given, changes: Given): Given {
  const all = Object.entries({ ...given, ...changes });
  return Object.fromEntries(all.filter(([, value]) => value !== undefined));
}

export function allowedBy(rule: Rule, shelf: readonly Named[] = readyMade): string {
  if ("oneOf" in rule) {
    return rule.oneOf.map((one) => one.const).join(", ");
  }
  if ("minimum" in rule) {
    return `${rule.minimum} to ${rule.maximum} in steps of ${rule.multipleOf}`;
  }
  return "anyOf" in rule
    ? `${rule.default}, or a color in small letters such as #1a2b3c`
    : shelf.map(({ name }) => name).join(", ");
}

function fits(rule: Rule, value: unknown, shelf: readonly Named[]): boolean {
  if ("oneOf" in rule) {
    return rule.oneOf.some((one) => one.const === value);
  }
  if ("minimum" in rule) {
    const { minimum, maximum, multipleOf } = rule;
    return (
      typeof value === "number" && value >= minimum && value <= maximum && value % multipleOf === 0
    );
  }
  if ("anyOf" in rule) {
    return value === rule.default || isColor(value);
  }
  return shelf.some(({ name }) => name === value);
}

const mistakeUnder = (
  rule: Rule,
  { name, value, shelf }: { name: string; value: unknown; shelf: readonly Named[] },
): string | undefined =>
  fits(rule, value, shelf)
    ? undefined
    : `"${name}" cannot be ${JSON.stringify(value)}. It can be: ${allowedBy(rule, shelf)}.`;

export const mistakeIn = (
  name: string,
  value: unknown,
  shelf: readonly Named[] = readyMade,
): string | undefined =>
  isKnown(name)
    ? mistakeUnder(rules[name], { name, value, shelf })
    : `There is no setting "${name}". There are: ${Object.keys(rules).join(", ")}.`;

export const mistakeInLook = (name: string, value: unknown): string | undefined =>
  isLook(name)
    ? mistakeUnder(rulesOfLook[name], { name, value, shelf: [] })
    : `There is no value "${name}" in a theme. There are: ${lookNames.join(", ")}.`;

export function mistakesIn({ given, themes }: Said): string[] {
  const shelf = shelfOf(themes);
  return layers.flatMap((layer) =>
    Object.entries(given[layer] ?? {}).flatMap(([name, value]) => {
      const mistake = name === "$schema" ? undefined : mistakeIn(name, value, shelf);
      return mistake ? [`${layer}: ${mistake}`] : [];
    }),
  );
}

function shelfOf(themes: readonly OwnTheme[]): readonly ThemeOnShelf[] {
  const all: readonly ThemeOnShelf[] = [
    ...readyMade.map((theme) => ({ ...theme, from: "tool" as const })),
    ...layers.flatMap((layer) => themes.filter(({ from }) => from === layer)),
  ];
  return [...new Map(all.map((theme) => [theme.name, theme])).values()];
}

const defaultsOf = (some: typeof allRules): Given =>
  Object.fromEntries(some.map(([name, rule]) => [name, rule.default]));
const atStart = defaultsOf(allRules);
const lookAtStart = defaultsOf(lookRules);

interface Level {
  readonly from: Settings["from"][SettingName];
  readonly says: Given;
}

function levelsOf(given: GivenBy, shelf: readonly ThemeOnShelf[]): Level[] {
  const beginWith = (theme: unknown): Level[] => [
    { from: "default", says: lookAtStart },
    { from: "theme", says: shelf.find(({ name }) => name === theme)?.values ?? {} },
  ];
  let { theme: holds } = atStart;
  const levels: Level[] = [{ from: "default", says: atStart }, ...beginWith(holds)];
  for (const layer of layers) {
    const says = Object.fromEntries(
      Object.entries(given[layer] ?? {}).filter(
        ([name, value]) => isKnown(name) && fits(rules[name], value, shelf),
      ),
    );
    const { theme = holds } = says;
    if (theme !== holds) {
      holds = theme;
      levels.push(...beginWith(theme));
    }
    levels.push({ from: layer, says });
  }
  return levels;
}

export function resolve({ given, themes }: Said): Settings {
  const shelf = shelfOf(themes);
  const levels = levelsOf(given, shelf);
  const each = (levelsThatCount: readonly Level[], pick: (last: Level, name: string) => unknown) =>
    Object.fromEntries(
      allRules.map(([name]) => {
        const last = levelsThatCount.findLast(({ says }) => Object.hasOwn(says, name));
        return [name, last && pick(last, name)];
      }),
    ) as unknown;
  const said = ({ says }: Level, name: string): unknown => says[name];
  const withoutUser = levels.filter(({ from }) => from !== "user");
  return {
    now: each(levels, said) as Values,
    from: each(levels, ({ from }) => from) as Settings["from"],
    without: each(withoutUser, said) as Values,
    themes: shelf,
  };
}

export const valuesAtStart: Values = resolve({ given: {}, themes: [] }).now;

export const differing = (now: Look): LookValues =>
  Object.fromEntries(
    lookNames.filter((name) => now[name] !== valuesAtStart[name]).map((name) => [name, now[name]]),
  );

export function readWritten(name: string, text: string): unknown {
  const rule = isKnown(name) ? rules[name] : undefined;
  const option = rule && optionCalled(text, rule);
  if (option !== undefined) {
    return option;
  }
  const isNumber = rule && "minimum" in rule && text.trim() !== "";
  return isNumber && !Number.isNaN(Number(text)) ? Number(text) : text;
}
