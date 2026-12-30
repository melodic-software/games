import dark from "./colors.json" with { type: "json" };
import light from "./light-colors.json" with { type: "json" };

const sets = { dark, light } satisfies Record<string, Record<keyof typeof dark, string>>;

/**
 * One set of colors as a rule for a style sheet. It lies in a layer, so whatever a page says about
 * the same name wins, wherever it stands. The rule holds plain colors, no light-dark(): a canvas
 * reads them as they are written, and refuses that function.
 */
export const colorRule = (place: ":host" | ":root", set: keyof typeof sets = "dark"): string =>
  `@layer look { ${place} { ${Object.entries(sets[set])
    .map(([name, color]) => `--${name}: ${color};`)
    .join(" ")} } }`;
