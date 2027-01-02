import dark from "@melodic-software/design-system/colors.json" with { type: "json" };
import light from "@melodic-software/design-system/light-colors.json" with { type: "json" };

import { type ContrastRule, shapes, texts } from "./color-pairs.ts";
import darkGreen from "./dark-green-colors.json" with { type: "json" };
import ownLight from "./light-colors.json" with { type: "json" };
import type { Look, LookName } from "./look-rules.ts";
import {
  type Colors,
  colorsFrom,
  groundOfPanel,
  hexOf,
  inkOn,
  isColored,
  mix,
  nextTo,
  oklchOf,
  type PageStyle,
  readable,
  type Scheme,
  schemeOf,
  type Wanted,
  wordsOn,
  worst,
} from "./page-colors.ts";

export interface PageSeen {
  readonly style: PageStyle;
  readonly colorScheme: Scheme;
  readonly grounds?: readonly string[] | undefined;
}

const neutralSets: Readonly<Record<Scheme, Colors>> = { dark, light };
const ownSets: Readonly<Record<Scheme, Colors>> = { dark: darkGreen, light: ownLight };
const grayOf = ({ paint, "on-paint": text }: typeof dark) => ({
  ground: groundOfPanel(paint),
  text,
});
const grays = { dark: grayOf(dark), light: grayOf(light) };
const otherThan = { dark: "light", light: "dark" } as const;
const percent = 100;
const circle = 360;

const tokens = {
  surface: "paint",
  onSurface: "on-paint",
  onSurfaceVariant: "on-paint-soft",
  surfaceContainer: "paint-deep",
  outline: "paint-edge",
  sliderTrack: "slot",
  input: "sheet",
  onInput: "on-sheet",
  inputBorder: "sheet-edge",
  button: "cap",
  buttonSide: "cap-side",
  primary: "go",
  onPrimary: "on-go",
  badge: "count",
  onBadge: "on-count",
  success: "best",
  warning: "usable",
  focusBorder: "focus",
  mark: "ink",
} as const satisfies Partial<Record<LookName, string>>;
export type ColorName = keyof typeof tokens;
export const colorNames = Object.keys(tokens) as ColorName[];
export const isColorName = (name: string): name is ColorName => Object.hasOwn(tokens, name);
export const tokenOf = (name: ColorName): string => tokens[name];
export const settingOf: ReadonlyMap<string, ColorName> = new Map(
  colorNames.map((name) => [tokenOf(name), name]),
);
const colorsByHand = (look: Look): Partial<Colors> =>
  Object.fromEntries(
    [...settingOf].flatMap(([token, name]) =>
      look[name] === "auto" ? [] : [[token, String(look[name])]],
    ),
  );

function schemeFor({ colorScheme: wished }: Look, seen: Scheme): Scheme {
  if (wished === "page") {
    return seen;
  }
  return wished === "opposite" ? otherThan[seen] : wished;
}

const palest = 0.09;
function groundFor({ ground, text }: PageStyle, share: number, scheme: Scheme) {
  const gray = grays[scheme];
  if (!ground) {
    return gray;
  }
  const isAsPage = schemeOf(ground) === scheme;
  const { c, h } = oklchOf(ground);
  const wished = isAsPage
    ? ground
    : hexOf({ mode: "oklch", l: oklchOf(gray.ground).l, c: Math.min(palest, c), h: h ?? 0 });
  return {
    ground: mix(gray.ground, wished, share),
    text: share === 1 && isAsPage && text ? text : gray.text,
  };
}

const turned = (hue: number, by: number): number => (hue + by + circle) % circle;
const angleBetween = (one: number, other: number): number =>
  Math.abs(turned(one - other, 1.5 * circle) - circle / 2);
const hueOf = (color: string): number => oklchOf(color).h ?? 0;
const colorsOf = ({ ground, accent }: PageStyle, least: number): string[] =>
  [ground, accent].filter((color) => color !== undefined).filter((one) => isColored(one, least));

const nearHue = 30;
function signalOn(style: PageStyle, scheme: Scheme): string {
  const { ink = "", other = "" } = neutralSets[scheme];
  const isNear = colorsOf(style, 0.06).some(
    (color) => angleBetween(hueOf(color), hueOf(ink)) < nearHue,
  );
  return isNear ? other : ink;
}

function hueAcross(style: PageStyle): number | undefined {
  const hues = colorsOf(style, 0.025).map(hueOf);
  const gaps = hues.map((hue) => {
    const size = Math.min(...hues.map((next) => turned(next - hue, 0) || circle));
    return { size, middle: turned(hue, size / 2) };
  });
  return gaps.sort((one, other) => other.size - one.size)[0]?.middle;
}
const isWarm = (h: number): boolean => h > 40 && h < 115;
const vividAt = (scheme: Scheme, h: number): string => {
  const onLight = isWarm(h) ? 0.64 : 0.56;
  return hexOf({ mode: "oklch", l: scheme === "dark" ? 0.79 : onLight, c: 0.17, h });
};
const isAlarm = (h: number): boolean => h > 5 && h < 40;
const clearlyMore = 1.2;
function opposite(style: PageStyle, scheme: Scheme): string | undefined {
  const hue = hueAcross(style);
  if (hue === undefined) {
    return undefined;
  }
  const chromaOf = (h: number): number => oklchOf(vividAt(scheme, h)).c;
  const [neighbor = hue] = [turned(hue, -nearHue), turned(hue, nearHue)]
    .filter((one) => !isAlarm(one))
    .sort((one, other) => chromaOf(other) - chromaOf(one));
  const isBetter = scheme === "light" && chromaOf(neighbor) > clearlyMore * chromaOf(hue);
  return vividAt(scheme, isBetter ? neighbor : hue);
}

interface Palette {
  readonly wanted: Wanted;
  readonly ink: string;
  readonly ready?: Colors;
}

function neutral({ style, colorScheme: seen }: PageSeen, look: Look, scheme: Scheme): Palette {
  const { accentColor, pageColor } = look;
  const main = (on: Scheme): string =>
    (accentColor === "complementary" ? opposite(style, on) : undefined) ?? signalOn(style, on);
  const accent = accentColor === "page" ? style.accent : main(scheme);
  return {
    wanted: {
      ...groundFor(style, pageColor / percent, scheme),
      accent,
      ...(accentColor === "page" ? { onAccent: style.onAccent } : { count: accent }),
    },
    ink: main(seen),
  };
}

const muted = {
  light: { ground: { l: 0.945, c: 0.026 }, text: { l: 0.25, c: 0.03 } },
  dark: { ground: { l: 0.265, c: 0.04 }, text: { l: 0.95, c: 0.012 } },
} as const;
function complementary(
  { style, colorScheme: seen }: PageSeen,
  scheme: Scheme,
): Palette | undefined {
  const [main, ink] = [opposite(style, scheme), opposite(style, seen)];
  if (!main || !ink) {
    return undefined;
  }
  const h = hueOf(main);
  const { ground, text } = muted[scheme];
  return {
    wanted: {
      ground: hexOf({ mode: "oklch", ...ground, h }),
      text: hexOf({ mode: "oklch", ...text, h }),
      accent: readable(main, [wordsOn(main)]),
      count: main,
    },
    ink,
  };
}

function seenOn(color: string, grounds: readonly string[], rule: ContrastRule): string {
  if (worst(color, grounds) >= rule.least) {
    return color;
  }
  const next = readable(color, grounds, rule.aim);
  const isSeen = worst(next, grounds) >= rule.least;
  return isSeen || grounds.length === 1 ? next : seenOn(color, grounds.slice(0, -1), rule);
}
function repaired(colors: Colors, mayChange: (token: string) => boolean): Colors {
  const next = { ...colors };
  for (const rule of [texts, shapes]) {
    for (const [front, grounds] of Object.entries(rule.groundsOf).filter(([token]) =>
      mayChange(token),
    )) {
      const colorOf = (token: string): string => next[token] ?? "";
      next[front] = seenOn(colorOf(front), grounds.map(colorOf), rule);
    }
  }
  return next;
}

const invisible = "#0000";
function asItIs(scheme: Scheme): Palette {
  const { [scheme]: set } = ownSets;
  const { paint = "", "on-paint": text, go: accent, "on-go": onAccent, usable: count = "" } = set;
  const { "on-mark": onCount = "", ink = "" } = set;
  const all = { ...set, count, "on-count": onCount, "go-line": invisible };
  return {
    wanted: { ground: paint, text, accent, onAccent, count },
    ink,
    ready: repaired({ ...all, ...inkOn(ink) }, () => true),
  };
}

function paletteFor(page: PageSeen, look: Look, scheme: Scheme): Palette {
  switch (look.palette) {
    case "own":
      return asItIs(scheme);
    case "complementary":
      return complementary(page, scheme) ?? neutral(page, look, scheme);
    case "neutral":
      return neutral(page, look, scheme);
  }
}

function withLineAroundGo(colors: Colors): Colors {
  const { go = "", "go-line": line = "", "on-paint-soft": soft = "" } = colors;
  const { paint = "", "paint-lit": lit = "" } = colors;
  const panel = [paint, lit];
  return worst(go, panel) >= shapes.least
    ? colors
    : { ...colors, "go-line": seenOn(line === invisible ? soft : line, panel, shapes) };
}

function baseFor({ wanted, ready }: Palette, byHand: Partial<Colors>, scheme: Scheme): Colors {
  const { paint, "on-paint": text, go } = byHand;
  if (ready && !paint && !text && !go) {
    return ready;
  }
  return colorsFrom(
    {
      ...wanted,
      ...(paint && { ground: paint, text: undefined, count: undefined }),
      ...(text && { text }),
      ...(go && { accent: go, onAccent: undefined }),
    },
    neutralSets[scheme],
  );
}

function followingFrom(byHand: Partial<Colors>): Partial<Colors> {
  const { paint, button, sheet, "on-sheet": onSheet, count } = byHand;
  return {
    ...(paint && { "paint-lit": nextTo(paint, "paint", "lit") }),
    ...(button && {
      "cap-lit": nextTo(button, "cap", "capLit"),
      "cap-down": nextTo(button, "cap", "capDown"),
    }),
    ...(sheet && { "sheet-lit": nextTo(sheet, "field", "deep") }),
    ...(onSheet && { "on-cap": onSheet }),
    ...(count && { "on-count": wordsOn(count) }),
  };
}

export function colorsOn(
  page: PageSeen,
  look: Look,
): { readonly colors: Colors; readonly colorScheme: Scheme } {
  const byHand = colorsByHand(look);
  const { paint, "on-paint": text, go, ink } = byHand;
  const scheme = paint ? schemeOf(paint) : schemeFor(look, page.colorScheme);
  const palette = paletteFor(page, look, scheme);
  const { accent } = page.style;
  const beneath = page.grounds && [...page.grounds, ...(accent ? [accent] : [])];
  const colors = repaired(
    {
      ...baseFor(palette, byHand, scheme),
      ...followingFrom(byHand),
      ...inkOn(ink ?? palette.ink, beneath),
      ...byHand,
    } as Colors,
    (token) => !settingOf.has(token),
  );
  return { colors: paint || text || go ? withLineAroundGo(colors) : colors, colorScheme: scheme };
}
