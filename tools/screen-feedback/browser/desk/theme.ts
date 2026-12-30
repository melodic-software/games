import dark from "@melodic-software/design-system/colors.json" with { type: "json" };
import light from "@melodic-software/design-system/light-colors.json" with { type: "json" };

import type { FrameStyle } from "../../core/contracts.ts";
import {
  type Colors,
  colorsFrom,
  inkBeside,
  type PageStyle,
  type Scheme,
  schemeOf,
} from "../../core/page-colors.ts";
import type { Values } from "../../core/settings.ts";
import { describeFrame } from "../surface/describe.ts";
import { readPageStyle, watchPageStyle } from "../surface/page-style.ts";

const sets: Readonly<Record<Scheme, Colors>> = { dark, light };
const percent = 100;
// Why: rounder corners than this would cut the words of the tool.
const roundest = 14;

type Look = Pick<Values, "theme" | "colorScheme" | "textSize">;
type Lines = Readonly<Record<string, string>>;

const rule = (selector: string, lines: Lines): string =>
  `${selector} { ${Object.entries(lines)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ")} }`;

function schemeSeen({ ground }: PageStyle, isPicture: boolean): Scheme {
  if (ground) {
    return schemeOf(ground);
  }
  const isLight = matchMedia("(prefers-color-scheme: light)").matches;
  return isPicture || !isLight ? "dark" : "light";
}

// Why: a person can want light on a dark page. The page then gives only font, accent and corners.
function groundFor({ ground, text }: PageStyle, scheme: Scheme): PageStyle & { ground: string } {
  return ground && schemeOf(ground) === scheme
    ? { ground, ...(text && { text }) }
    : { ground: sets[scheme].paint ?? "" };
}

function linesOfPage({ font, corner }: PageStyle): Lines {
  const round = corner === undefined ? undefined : Math.min(roundest, corner);
  return {
    ...(font && {
      "--words": `${font}, "Screen Words", sans-serif`,
      "--letters-apart": "0",
      "--words-apart": "0",
    }),
    ...(round !== undefined && {
      "--round": `min(${round}px, 0.7em)`,
      "--round-panel": `min(${1.4 * round}px, 1.2em)`,
    }),
  };
}

// Why: the red key on the dark green of the own look has 1.3:1. A line around it shows where it ends.
const rim = rule(".cap.go:not([disabled], :focus-visible)", {
  outline: "1px solid color-mix(in oklab, var(--go), var(--on-go) 60%)",
  "outline-offset": "-1px",
});
// Why: where a page begins on the right, its first words would lie under a panel on the right.
const onTheLeft = `@media (width >= 480px) { ${rule(".desk", { right: "auto", left: "12px" })} }`;

interface Around {
  readonly isPicture: boolean;
  readonly zoomAround: number;
}
function rulesFor(style: PageStyle, { isPicture, zoomAround }: Around, look: Look): string {
  const scheme = look.colorScheme === "page" ? schemeSeen(style, isPicture) : look.colorScheme;
  const own = sets[scheme];
  // Why: a page without any style of its own has none to take over.
  const isOfPage = look.theme === "page" && style.ground !== undefined && style.text !== undefined;
  const { text: _text, ground: _ground, ...others } = style;
  const colors = isOfPage
    ? colorsFrom({ ...others, ...groundFor(style, scheme) }, own)
    : { ...own, ...inkBeside(style.accent, own) };
  return [
    rule(":host", {
      ...Object.fromEntries(Object.entries(colors).map(([name, color]) => [`--${name}`, color])),
      ...(isOfPage && linesOfPage(style)),
      "--larger": String(look.textSize / percent),
      // Why: the parts take everything from the host that a page could have said, and this with it.
      "color-scheme": `${scheme} !important`,
      // Why: marks are in pixels of the window, and a zoom of the page would multiply them again.
      zoom: `${1 / zoomAround} !important`,
    }),
    ...(isOfPage || scheme === "light" ? [] : [rim]),
    ...(style.isFromRight ? [onTheLeft] : []),
  ].join("\n");
}

interface Given {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly sheet: CSSStyleSheet;
  readonly look: Look;
  readonly read: (style: PageStyle) => void;
  readonly signal: AbortSignal;
}
const nameOf = ({ selector }: FrameStyle["frame"]): string => JSON.stringify(selector);

/** Keeps the tool dressed for the page that it is on. */
export function openTheme({ host, root, sheet, look: first, read, signal }: Given) {
  const inFrames = new Map<string, PageStyle>();
  let look = first;
  let worn = "";

  function dress(): void {
    const { style, isDeclared, frame, isPicture } = readPageStyle(host);
    const inFrame = frame && !isDeclared ? inFrames.get(nameOf(describeFrame(frame))) : undefined;
    const zoomAround = (host.parentElement ?? document.documentElement).currentCSSZoom;
    const next = rulesFor(inFrame ?? style, { isPicture, zoomAround }, look);
    if (next !== worn) {
      worn = next;
      sheet.replaceSync(next);
    }
    read(style);
  }
  watchPageStyle(dress, { tool: root, signal });
  dress();
  return {
    set(next: Look): void {
      if (next !== look) {
        look = next;
        dress();
      }
    },
    hearFrame({ frame, style }: FrameStyle): void {
      inFrames.set(nameOf(frame), style);
      dress();
    },
  };
}
