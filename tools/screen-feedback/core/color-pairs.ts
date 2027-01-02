import { forShapes, forText } from "./page-colors.ts";

export interface ContrastRule {
  readonly least: number;
  readonly aim: number;
  readonly groundsOf: Readonly<Record<string, readonly string[]>>;
}

export const texts: ContrastRule = {
  least: 4.5,
  aim: forText,
  groundsOf: {
    "on-paint": ["paint", "paint-lit", "paint-deep", "slot", "table-lit"],
    "on-paint-soft": ["paint", "paint-lit", "paint-deep", "slot"],
    "on-glass": ["glass", "glass-lit", "table", "table-lit"],
    "on-glass-soft": ["glass", "glass-lit", "table", "table-lit"],
    "on-cap": ["cap", "cap-lit", "cap-down"],
    "on-cap-soft": ["cap", "cap-lit", "sheet"],
    "on-sheet": ["sheet", "sheet-lit", "cap", "cap-lit", "cap-down"],
    "on-sheet-soft": ["sheet"],
    "on-go": ["go", "go-lit"],
    "on-count": ["count"],
    "on-ink": ["ink"],
    "sheet-alarm": ["sheet"],
    best: ["glass", "table", "paint"],
    usable: ["paint", "glass", "table", "table-lit"],
    changed: ["paint", "paint-lit", "glass", "slot"],
    "on-mark": ["best", "usable", "changed"],
    other: ["on-mark"],
  },
};
export const shapes: ContrastRule = {
  least: 3,
  aim: forShapes,
  groundsOf: {
    focus: ["paint", "paint-deep", "slot", "table"],
    "sheet-focus": ["sheet", "cap"],
    "sheet-edge": ["sheet"],
    count: ["paint", "paint-lit"],
    "lamp-on": ["cap-down"],
  },
};
