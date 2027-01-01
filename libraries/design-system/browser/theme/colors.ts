import dark from "./colors.json" with { type: "json" };
import light from "./light-colors.json" with { type: "json" };

const sets = { dark, light } satisfies Record<string, Record<keyof typeof dark, string>>;
type Place = ":host" | ":root";

const ruleOf = (place: Place, set: keyof typeof sets): string =>
  `${place} { color-scheme: ${set}; ${Object.entries(sets[set])
    .map(([name, color]) => `--${name}: ${color};`)
    .join(" ")} }`;

/**
 * The colors as a rule for a style sheet, as light or dark as this person set the computer. It lies
 * in a layer, so whatever a page says about the same name wins, wherever it stands. The rule holds
 * plain colors, no light-dark(): a canvas reads them as they are written, and refuses that function.
 */
export const colorRule = (place: Place): string =>
  `@layer look { ${ruleOf(place, "dark")} @media (prefers-color-scheme: light) { ${ruleOf(place, "light")} } }`;
