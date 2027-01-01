import dark from "@melodic-software/design-system/colors.json" with { type: "json" };
import light from "@melodic-software/design-system/light-colors.json" with { type: "json" };

import {
  type Colors,
  colorsFrom,
  hexOf,
  inkOn,
  isColored,
  mix,
  oklchOf,
  type PageStyle,
  type Scheme,
  schemeOf,
} from "./page-colors.ts";
import type { Values } from "./settings.ts";

export type Levers = Omit<Values, "enter" | "shortcut">;
export interface PageSeen {
  readonly style: PageStyle;
  readonly scheme: Scheme;
  readonly grounds?: readonly string[] | undefined;
}
export type Lines = Readonly<Record<string, string>>;

const sets: Readonly<Record<Scheme, Colors>> = { dark, light };
const grays: Readonly<Record<Scheme, { readonly ground: string; readonly text: string }>> = {
  dark: { ground: "#1f1f22", text: "#ececef" },
  light: { ground: "#f1f1f2", text: "#1d1d20" },
};
const otherThan = { dark: "light", light: "dark" } as const;
const percent = 100;
const circle = 360;

function schemeFor({ theme }: Levers, seen: Scheme): Scheme {
  if (theme === "page") {
    return seen;
  }
  return theme === "opposite" ? otherThan[seen] : theme;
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
  const { ink = "", other = "" } = sets[scheme];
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

const wellSeen = 50;
function borderFor(strength: number, colors: Colors): string {
  const { paint = "", "paint-edge": edge = "", "on-paint": words = "" } = colors;
  if (strength === 0) {
    return "0 0 #0000";
  }
  const beyond = Math.max(0, strength - wellSeen) / wellSeen;
  const color =
    beyond > 0 ? mix(edge, words, beyond) : mix(paint, edge, 0.4 + (0.6 * strength) / wellSeen);
  return `0 0 0 ${1 + 2 * beyond}px ${color}`;
}
function shadowFor(strength: number, scheme: Scheme): string {
  const depth = strength / percent;
  const alpha = Math.min(0.85, depth * (scheme === "dark" ? 0.4 : 0.2));
  const far = Math.max(1, depth);
  return `0 calc(${far / 4} * var(--u)) calc(${far} * var(--u)) rgb(0 0 0 / ${alpha})`;
}

const roundest = 14;
function fromPage({ font, corner }: PageStyle, levers: Levers): Lines {
  const round = Math.min(roundest, corner ?? 0);
  return {
    ...(levers.font === "page" &&
      font && {
        "--words": `${font}, "Screen Words", sans-serif`,
        "--letters-apart": "0",
        "--words-apart": "0",
      }),
    ...(levers.corners === "page" &&
      corner !== undefined && {
        "--round": `min(${round}px, 0.7em)`,
        "--round-panel": `min(${1.4 * round}px, 1.2em)`,
      }),
  };
}

export function lookOn({ style, scheme: seen, grounds }: PageSeen, levers: Levers): Lines {
  const { mainColor, pageColor, shadow, border, textSize } = levers;
  const scheme = schemeFor(levers, seen);
  const main = (on: Scheme): string =>
    (mainColor === "opposite" ? opposite(style, on) : undefined) ?? signalOn(style, on);
  const accent = mainColor === "page" ? style.accent : main(scheme);
  const colors = colorsFrom(
    {
      ...groundFor(style, pageColor / percent, scheme),
      accent,
      ...(mainColor === "page" ? { onAccent: style.onAccent } : { count: accent }),
    },
    sets[scheme],
  );
  const beneath = grounds && [...grounds, ...(style.accent ? [style.accent] : [])];
  const all = { ...colors, ...inkOn(main(seen), beneath) };
  return {
    ...Object.fromEntries(Object.entries(all).map(([name, color]) => [`--${name}`, color])),
    "--afloat": `inset 0 1px 0 var(--paint-shine), ${borderFor(border, colors)}, ${shadowFor(shadow, scheme)}`,
    "--larger": String(textSize / percent),
    ...fromPage(style, levers),
    "color-scheme": `${scheme} !important`,
  };
}
