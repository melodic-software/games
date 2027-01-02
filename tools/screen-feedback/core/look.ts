import type { Look } from "./look-rules.ts";
import type { PageStyle, Scheme } from "./page-colors.ts";
import { colorsOn, type PageSeen } from "./theme-colors.ts";

export type Lines = Readonly<Record<string, string>>;
export const declarationsOf = (lines: Lines): string =>
  Object.entries(lines)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ");

const percent = 100;
const ownLetters = '"Screen Words", sans-serif';

function shadowFor(strength: number, scheme: Scheme): string {
  const depth = strength / percent;
  const alpha = Math.min(0.85, depth * (scheme === "dark" ? 0.4 : 0.2));
  const far = Math.max(1, depth);
  return `0 calc(${far / 4} * var(--u)) calc(${far} * var(--u)) rgb(0 0 0 / ${alpha})`;
}

const spaces = {
  "--space-hair": 0.125,
  "--space-tight": 0.25,
  "--space-near": 0.5,
  "--space": 0.75,
  "--space-wide": 1,
  "--space-far": 1.5,
};
const spacesFor = ({ spacing }: Look): Lines =>
  Object.fromEntries(
    Object.entries(spaces).map(([name, size]) => [
      name,
      `calc(${(size * spacing) / percent} * var(--u))`,
    ]),
  );

const lettersOf = {
  system: { fontFamily: "system-ui, sans-serif" },
  serif: { fontFamily: 'Georgia, "Times New Roman", serif' },
  mono: { fontFamily: "ui-monospace, Consolas, monospace" },
};
function lettersFor({ font }: Look, { font: ofPage }: PageStyle): Lines {
  if (font === "own" || (font === "page" && !ofPage)) {
    return { "--words": ownLetters };
  }
  return {
    "--words": font === "page" ? `${ofPage}, ${ownLetters}` : lettersOf[font].fontFamily,
    "--letters-apart": "0",
    "--words-apart": "0",
  };
}

const roundest = 14;
function cornersFor({ radiusFrom, radius, panelRadius }: Look, { corner }: PageStyle): Lines {
  if (radiusFrom === "own" || corner === undefined) {
    return { "--round": `${radius}px`, "--round-panel": `${panelRadius}px` };
  }
  const round = Math.min(roundest, corner);
  return { "--round": `min(${round}px, 0.7em)`, "--round-panel": `min(${1.4 * round}px, 1.2em)` };
}

export function lookOn(page: PageSeen, look: Look): Lines {
  const { colors, colorScheme } = colorsOn(page, look);
  const { textSize, buttonHeight, targetSize, buttonDepth, border, shadow, opacity } = look;
  return {
    ...Object.fromEntries(Object.entries(colors).map(([name, color]) => [`--${name}`, color])),
    "--go-line": colors["go-line"] ?? "",
    "--on-count": colors["on-count"] ?? "",
    "--on-ink": colors["on-ink"] ?? "",
    ...spacesFor(look),
    ...lettersFor(look, page.style),
    ...cornersFor(look, page.style),
    "--larger": String(textSize / percent),
    "--tall": String(buttonHeight / percent),
    "--target": `${targetSize}px`,
    "--lift": `calc(${(0.1875 * buttonDepth) / percent} * var(--u))`,
    "--afloat": `inset 0 1px 0 var(--paint-shine), 0 0 0 ${border}px var(--paint-edge), ${shadowFor(shadow, colorScheme)}`,
    "--solid": `${opacity}%`,
    "color-scheme": `${colorScheme} !important`,
  };
}
