import { type ContrastRule, shapes, texts } from "./color-pairs.ts";
import type { Look } from "./look-rules.ts";
import { type Colors, contrast, luminance, mix } from "./page-colors.ts";
import { type ColorName, colorsOn, type PageSeen, settingOf } from "./theme-colors.ts";

export interface ContrastFault {
  readonly front: ColorName;
  readonly ground: ColorName;
  readonly seen: number;
  readonly least: number;
}

const followsFrom: Readonly<Record<string, string>> = {
  "paint-lit": "paint",
  glass: "paint",
  "glass-lit": "paint",
  table: "paint",
  "table-lit": "paint",
  "cap-lit": "cap",
  "cap-down": "cap",
  "go-lit": "go",
  "sheet-lit": "sheet",
};
const panel: readonly string[] = ["paint", "paint-lit"];

function seenThrough(front: string, ground: string, opacity: number): number {
  const ends = ["#000000", "#ffffff"].map((beneath) => mix(beneath, ground, opacity / 100));
  const [darkest = 0, lightest = 0] = ends.map(luminance);
  const own = luminance(front);
  return own >= darkest && own <= lightest
    ? 1
    : Math.min(...ends.map((end) => contrast(front, end)));
}

function pairsIn({ least, groundsOf }: ContrastRule, colors: Colors, opacity: number) {
  return Object.entries(groundsOf).flatMap(([token, grounds]) => {
    const front = settingOf.get(token);
    return grounds.flatMap((under): ContrastFault[] => {
      const ground = settingOf.get(followsFrom[under] ?? under);
      const [one = "", other = ""] = [colors[token], colors[under]];
      const seen = panel.includes(under) ? seenThrough(one, other, opacity) : contrast(one, other);
      return front && ground ? [{ front, ground, seen, least }] : [];
    });
  });
}

export function contrastFaults(page: PageSeen, look: Look): readonly ContrastFault[] {
  const { colors } = colorsOn(page, look);
  const worst = new Map<string, ContrastFault>();
  for (const pair of [texts, shapes].flatMap((rule) => pairsIn(rule, colors, look.opacity))) {
    const key = `${pair.front} on ${pair.ground}`;
    if (pair.seen < (worst.get(key)?.seen ?? pair.least)) {
      worst.set(key, pair);
    }
  }
  return [...worst.values()];
}
