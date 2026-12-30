import {
  clampChroma,
  formatHex,
  modeLab,
  modeLch,
  modeLrgb,
  modeOklab,
  modeOklch,
  modeP3,
  modeRgb,
  type Oklch,
  parse,
  useMode,
  wcagContrast,
} from "culori/fn";

for (const mode of [modeRgb, modeLrgb, modeOklab, modeLab, modeLch, modeP3]) {
  useMode(mode as typeof modeRgb);
}
const oklch = useMode(modeOklch);

/** What the tool read from a page. What the page does not say is missing. */
export interface PageStyle {
  /** The background that is really seen, not only that of the body. */
  readonly ground?: string;
  readonly text?: string;
  readonly accent?: string;
  /** What the page itself writes with on its accent. */
  readonly onAccent?: string;
  readonly font?: string;
  /** In pixels. */
  readonly corner?: number;
  readonly isFromRight?: boolean;
}
/** By the names of the design system. */
export type Colors = Readonly<Record<string, string>>;
export type Scheme = "light" | "dark";

const white = "#ffffff";
const black = "#000000";
// Why: colors are rounded, so this is a little more than the 4.5 and 3 of WCAG.
const forText = 4.6;
const forShapes = 3.1;
const steps = 14;

const oklchOf = (color: string): Oklch => ({
  h: 0,
  ...(oklch(color) as Oklch),
});
const hexOf = (color: Oklch): string => formatHex(clampChroma(color, "oklch")) ?? white;
export const contrast = wcagContrast;
const isDark = (color: string): boolean => contrast(white, color) >= contrast(black, color);
export const schemeOf = (ground: string): Scheme => (isDark(ground) ? "dark" : "light");
export const isColored = (color: string, least = 0.04): boolean => (oklch(color)?.c ?? 0) > least;

const worst = (color: string, grounds: readonly string[]): number =>
  Math.min(...grounds.map((ground) => contrast(color, ground)));

function readable(color: string, grounds: readonly string[], least = forText): string {
  if (worst(color, grounds) >= least) {
    return color;
  }
  const start = oklchOf(color);
  const at = (l: number): string => hexOf({ ...start, l });
  const end = worst(black, grounds) > worst(white, grounds) ? 0 : 1;
  let [tooNear, far] = [start.l, end];
  for (let step = 0; step < steps; step += 1) {
    const middle = (tooNear + far) / 2;
    if (worst(at(middle), grounds) >= least) {
      far = middle;
    } else {
      tooNear = middle;
    }
  }
  return at(far);
}
function lighter(color: string, by: number): string {
  const { l, ...others } = oklchOf(color);
  return hexOf({ ...others, l: Math.min(1, Math.max(0, l + by)) });
}

function mix(one: string, other: string, share: number): string {
  const [a, b] = [one, other].map((color) => {
    const parsed = parse(color);
    return parsed?.mode === "rgb" ? parsed : { r: 0, g: 0, b: 0 };
  });
  const channel = (name: "r" | "g" | "b"): number =>
    (a?.[name] ?? 0) * (1 - share) + (b?.[name] ?? 0) * share;
  return formatHex({
    mode: "rgb",
    r: channel("r"),
    g: channel("g"),
    b: channel("b"),
  });
}
/** What is seen when a color that may be clear in part lies over another. */
export function over(color: string, ground: string): string {
  const top = parse(color);
  return mix(ground, formatHex(top) ?? ground, top?.alpha ?? 1);
}
/** What a gradient looks like from afar. */
export const meanOf = ([first = white, ...others]: readonly string[]): string =>
  others.reduce((mean, next, at) => mix(mean, over(next, white), 1 / (at + 2)), over(first, white));

const surfaces: Readonly<Record<Scheme, Readonly<Record<string, number>>>> = {
  dark: {
    paint: 0.035,
    lit: 0.055,
    deep: -0.03,
    slot: -0.05,
    cap: 0.09,
    capLit: 0.13,
    capDown: 0.02,
    field: -0.02,
  },
  light: {
    paint: 0.012,
    lit: 0.03,
    deep: -0.035,
    slot: -0.055,
    cap: 0.03,
    capLit: -0.02,
    capDown: -0.06,
    field: 0.03,
  },
};

/**
 * All colors of the tool, made from two or three of a page. None is taken over as it is: each gets
 * lighter or darker until it can be read on everything that lies behind it.
 */
export function colorsFrom(
  { ground, text, accent, onAccent }: PageStyle & { readonly ground: string },
  own: Colors,
): Colors {
  const scheme = schemeOf(ground);
  const pole = scheme === "dark" ? white : black;
  const ownOf = (name: string): string => own[name] ?? pole;
  // Why: on a middle gray only black or only white can be read, so every surface keeps away from it.
  const base = readable(ground, [pole], forText + 0.9);
  const on = Object.fromEntries(
    Object.entries(surfaces[scheme]).map(([name, by]) => [
      name,
      readable(lighter(base, by), [pole], forText + 0.5),
    ]),
  );
  const { paint = base, lit = base, deep = base, slot = base, field = base } = on;
  const { cap = base, capLit = base, capDown = base } = on;
  const grounds = Object.values(on);
  const around = [...grounds, ground];

  const words = readable(text ?? pole, grounds);
  const soft = readable(mix(words, paint, 0.28), grounds);
  const edge = readable(mix(words, paint, 0.5), around, forShapes);
  const focus = readable(accent ?? words, grounds, forShapes);
  const sign = (name: string, least?: number): string => readable(ownOf(name), grounds, least);
  const best = sign("best");
  const go = keyColor(accent ?? words, onAccent, around);
  return {
    ...own,
    ...inkBeside(accent, own),
    paint,
    "paint-lit": lit,
    "paint-deep": deep,
    "paint-shine": scheme === "dark" ? lighter(paint, 0.07) : white,
    "paint-edge": edge,
    "on-paint": words,
    "on-paint-soft": soft,
    "on-paint-hover": `${words}1f`,
    slot,
    "groove-dark": slot,
    "groove-lit": scheme === "dark" ? lighter(paint, 0.05) : white,
    glass: field,
    "glass-lit": lit,
    "on-glass": words,
    "on-glass-soft": soft,
    table: deep,
    "table-lit": cap,
    cap,
    "cap-lit": capLit,
    "cap-down": capDown,
    "cap-side": edge,
    "cap-off-edge": edge,
    "cap-shine": scheme === "dark" ? "#ffffff24" : white,
    "on-cap": words,
    "on-cap-soft": soft,
    "on-cap-off": soft,
    go,
    "go-lit": lighter(go, isDark(go) ? -0.04 : 0.04),
    "go-side": lighter(go, -0.14),
    "on-go": wordsOn(go, onAccent),
    sheet: field,
    "sheet-lit": deep,
    "sheet-line": slot,
    "sheet-edge": edge,
    "on-sheet": words,
    "on-sheet-soft": soft,
    "sheet-alarm": sign("sheet-alarm"),
    best,
    usable: sign("usable"),
    changed: sign("changed"),
    other: sign("other"),
    "on-mark": wordsOn(best, own["on-mark"]),
    no: soft,
    "lamp-on": sign("lamp-on", forShapes),
    focus,
    "sheet-focus": focus,
    "focus-edge": paint,
  };
}

const wordsOn = (fill: string, wished?: string): string =>
  wished && contrast(wished, fill) >= forText ? wished : isDark(fill) ? white : black;

// Why: white words on a pale key are the page's own form, so the key gives way as long as it stays visible.
function keyColor(wished: string, words: string | undefined, around: readonly string[]): string {
  const seen = readable(wished, around, forShapes);
  const fitting = words ? readable(seen, [words]) : seen;
  return worst(fitting, around) >= forShapes ? fitting : seen;
}

const alike = 0.13;
/** Marks lie on the page. They keep the color of the tool, unless the page uses nearly the same. */
export function inkBeside(accent: string | undefined, own: Colors): Colors {
  if (accent === undefined) {
    return {};
  }
  const [ink, page] = [oklchOf(own.ink ?? white), oklchOf(accent)];
  const angle = (((ink.h ?? 0) - (page.h ?? 0)) * Math.PI) / 180;
  const hues = ink.c ** 2 + page.c ** 2 - 2 * ink.c * page.c * Math.cos(angle);
  const apart = Math.hypot(ink.l - page.l, Math.sqrt(Math.max(0, hues)));
  return apart < alike ? { ink: own.other ?? white } : {};
}
