import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import { isAllowed, saysAllowed } from "./allowed.ts";
import {
  type CommentKinds,
  kindsIn,
  mistakeInKinds,
  nameOfKinds,
  readKinds,
} from "./comment-kinds.ts";
import { controlIn, namedControls, rulesOfControls, withControl } from "./control-rules.ts";
import type { ControlValues } from "./controls.ts";
import type { FeedbackSettings } from "./generated/feedback-settings.ts";
import {
  isColor,
  isLook,
  type Look,
  lookNames,
  lookRules,
  type Rule,
  rulesOfLook,
} from "./look-rules.ts";
import { type LookValues, type OnlyNamed, readyMade, type Theme } from "./ready-made.ts";
import {
  type Given,
  mistakeInPlacement,
  namedPlacements,
  type Placements,
  placementsIn,
  readPlacement,
  windowIn,
  windowsNamedIn,
  withPlacement,
} from "./window-placements.ts";

export { isRecord } from "./window-placements.ts";

import { readAs } from "./written-value.ts";

export type { Given };

type OwnValues = Required<
  Omit<OnlyNamed<FeedbackSettings>, "$schema" | "commentKinds" | "controls" | "windows">
>;
export type Values = Readonly<OwnValues & ControlValues>;
export type SettingName = keyof Values;

export const layers = ["repository", "user"] as const;
export type Layer = (typeof layers)[number];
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
  readonly windows: Placements;
  readonly windowsOfUser: readonly string[];
  readonly commentKinds?: CommentKinds;
}

type Named = Pick<Theme, "name">;

const {
  $schema: _forEditors,
  controls: _states,
  windows: _placements,
  commentKinds: _kinds,
  ...ofTool
} = schema.properties;
const rules: Readonly<Record<SettingName, Rule>> = {
  ...ofTool,
  ...rulesOfControls,
  ...rulesOfLook,
};
export const allRules = Object.entries(rules) as [SettingName, Rule][];

const isKnown = (name: string): name is SettingName => Object.hasOwn(rules, name);

export function withChanges(given: Given, changes: Given): Given {
  let next = given;
  for (const [name, value] of Object.entries(changes)) {
    const [window, control] = [windowIn(name), controlIn(name)];
    if (window !== undefined) {
      next = withPlacement(next, window, value);
    } else if (control === undefined) {
      next = { ...next, [name]: value };
    } else {
      next = withControl(next, control, value);
    }
  }
  return Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
}

export function allowedBy(rule: Rule, shelf: readonly Named[] = readyMade): string {
  if ("oneOf" in rule || "minimum" in rule) {
    return saysAllowed(rule);
  }
  return "anyOf" in rule
    ? `${rule.default}, or a color in small letters such as #1a2b3c`
    : shelf.map(({ name }) => name).join(", ");
}

function fits(rule: Rule, value: unknown, shelf: readonly Named[]): boolean {
  if ("oneOf" in rule || "minimum" in rule) {
    return isAllowed(rule, value);
  }
  return "anyOf" in rule
    ? value === rule.default || isColor(value)
    : shelf.some(({ name }) => name === value);
}

const mistakeUnder = (
  rule: Rule,
  { name, value, shelf }: { name: string; value: unknown; shelf: readonly Named[] },
): string | undefined =>
  fits(rule, value, shelf)
    ? undefined
    : `"${name}" cannot be ${JSON.stringify(value)}. It can be: ${allowedBy(rule, shelf)}.`;

export function mistakeIn(
  name: string,
  value: unknown,
  shelf: readonly Named[] = readyMade,
): string | undefined {
  if (windowIn(name)) {
    return mistakeInPlacement(name, value);
  }
  if (name === nameOfKinds) {
    return mistakeInKinds(value);
  }
  return isKnown(name)
    ? mistakeUnder(rules[name], { name, value, shelf })
    : `There is no setting "${name}". There are: ${Object.keys(rules).join(", ")}, ${nameOfKinds}.`;
}

export const mistakeInLook = (name: string, value: unknown): string | undefined =>
  isLook(name)
    ? mistakeUnder(rulesOfLook[name], { name, value, shelf: [] })
    : `There is no value "${name}" in a theme. There are: ${lookNames.join(", ")}.`;

function namedValues(given: Given): [string, unknown][] {
  const { $schema: _forEditors, controls: _states, windows: _placements, ...others } = given;
  return [...Object.entries(others), ...namedControls(given), ...namedPlacements(given)];
}
export function mistakesIn({ given, themes }: Said): string[] {
  const shelf = shelfOf(themes);
  return layers.flatMap((layer) =>
    namedValues(given[layer] ?? {}).flatMap(([name, value]) => {
      const mistake = mistakeIn(name, value, shelf);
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
      namedValues(given[layer] ?? {}).filter(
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
  const ofLayers = layers.map((layer) => given[layer]);
  const commentKinds = kindsIn(ofLayers);
  return {
    ...(commentKinds && { commentKinds }),
    now: each(levels, said) as Values,
    from: each(levels, ({ from }) => from) as Settings["from"],
    without: each(withoutUser, said) as Values,
    themes: shelf,
    windows: placementsIn(ofLayers),
    windowsOfUser: windowsNamedIn(given.user),
  };
}

export function withSetting(settings: Settings, name: string, value: unknown): Settings {
  const { now, from, windows, themes } = settings;
  if (value === undefined || name === "theme" || mistakeIn(name, value, themes) !== undefined) {
    return settings;
  }
  const window = windowIn(name);
  if (window !== undefined) {
    return { ...settings, windows: placementsIn([withPlacement({ windows }, window, value)]) };
  }
  return isKnown(name)
    ? { ...settings, now: { ...now, [name]: value }, from: { ...from, [name]: "user" } }
    : settings;
}

export const valuesAtStart: Values = resolve({ given: {}, themes: [] }).now;

export const differing = (now: Look): LookValues =>
  Object.fromEntries(
    lookNames.filter((name) => now[name] !== valuesAtStart[name]).map((name) => [name, now[name]]),
  );

export const readWritten = (name: string, text: string): { name: string; value: unknown } =>
  name === nameOfKinds
    ? { name, value: readKinds(text) }
    : (readPlacement(name, text) ?? {
        name,
        value: readAs(isKnown(name) ? rules[name] : undefined, text),
      });
