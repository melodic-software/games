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
export const forShapes = 3.1;
const steps = 14;

export const oklchOf = (color: string): Oklch => ({
  h: 0,
  ...(oklch(color) as Oklch),
});
export const hexOf = (color: Oklch): string => formatHex(clampChroma(color, "oklch")) ?? white;
export const contrast = wcagContrast;
const isDark = (color: string): boolean => contrast(white, color) >= contrast(black, color);
export const schemeOf = (ground: string): Scheme => (isDark(ground) ? "dark" : "light");
export const isColored = (color: string, least = 0.04): boolean => (oklch(color)?.c ?? 0) > least;

const worst = (color: string, grounds: readonly string[]): number =>
  Math.min(...grounds.map((ground) => contrast(color, ground)));

export function readable(color: string, grounds: readonly string[], least = forText): string {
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

export function mix(one: string, other: string, share: number): string {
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

interface Wanted {
  readonly ground: string;
  readonly text?: string | undefined;
  readonly accent?: string | undefined;
  readonly onAccent?: string | undefined;
  readonly count?: string | undefined;
}
/**
 * All colors of the tool. Whatever is written gets lighter or darker until it can be read on
 * everything that lies behind it. The main key keeps its color: where it does not stand out by
 * itself, a line around it does. A yellow that gets darker until it stands out is a brown.
 */
export function colorsFrom({ ground, text, accent, onAccent, count }: Wanted, own: Colors): Colors {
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

  const words = readable(text ?? pole, grounds);
  const soft = readable(mix(words, paint, 0.28), grounds);
  const edge = readable(mix(words, paint, 0.5), grounds, forShapes);
  const sign = (name: string, least?: number): string => readable(ownOf(name), grounds, least);
  const best = sign("best");
  const go = accent ?? words;
  const counted = readable(count ?? soft, grounds, forShapes);
  return {
    ...own,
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
    "go-line": worst(go, grounds) < forShapes ? soft : "#0000",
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
    count: counted,
    "on-count": wordsOn(counted),
    no: soft,
    "lamp-on": sign("lamp-on", forShapes),
    focus: words,
    "sheet-focus": words,
    "focus-edge": paint,
  };
}

const wordsOn = (fill: string, wished?: string): string =>
  wished && contrast(wished, fill) >= forText ? wished : isDark(fill) ? white : black;

interface Ink {
  readonly ink: string;
  readonly "ink-edge": string;
  readonly "on-ink": string;
}
const edges = [white, "#111113"];
// Why: the color is taken as it is found here, so nothing is lost by rounding.
const leastOfInk = 3;
const shifts = Array.from({ length: 50 }, (_, at) => at / 50);
/**
 * A mark lies on the page, where one color alone is lost sooner or later. So on every ground the
 * line or its edge has to be seen. Without grounds that holds for every color there is.
 */
export function inkOn(wished: string, grounds?: readonly string[]): Ink {
  const start = oklchOf(wished);
  const isSeen = (ink: string, edge: string): boolean =>
    grounds
      ? contrast(ink, edge) >= leastOfInk &&
        grounds.every((one) => Math.max(contrast(ink, one), contrast(edge, one)) >= leastOfInk)
      : // Why: the worst ground lies in the middle between the two.
        contrast(ink, edge) >= leastOfInk ** 2;
  for (const by of shifts) {
    for (const l of [start.l - by, start.l + by].filter((one) => one >= 0 && one <= 1)) {
      const ink = by === 0 ? wished : hexOf({ ...start, l });
      const edge = edges.find((one) => isSeen(ink, one));
      if (edge) {
        return { ink, "ink-edge": edge, "on-ink": wordsOn(ink) };
      }
    }
  }
  return { ink: black, "ink-edge": white, "on-ink": white };
}
