import colors from "./colors.json" with { type: "json" };

/**
 * The colors as one rule for a style sheet. They lie in a layer, so whatever a page says about the
 * same name wins, wherever it stands.
 */
export const colorRule = (place: ":host" | ":root"): string =>
  `@layer look { ${place} { ${Object.entries(colors)
    .map(([name, color]) => `--${name}: ${color};`)
    .join(" ")} } }`;
