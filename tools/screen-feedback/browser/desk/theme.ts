import type { FrameStyle } from "../../core/contracts.ts";
import { type Lines, lookOn } from "../../core/look.ts";
import type { Look } from "../../core/look-rules.ts";
import { type PageStyle, type Scheme, schemeOf } from "../../core/page-colors.ts";
import { describeFrame } from "../surface/describe.ts";
import { readPageStyle, watchPageStyle } from "../surface/page-style.ts";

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

const onTheLeft = `@media (width >= 480px) { ${rule(".desk", { right: "auto", left: "12px" })} }`;

interface Given {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly sheet: CSSStyleSheet;
  readonly look: Look;
  readonly read: (style: PageStyle) => void;
  readonly signal: AbortSignal;
}
function zoomOf(element: Element): number {
  const { currentCSSZoom: known }: Partial<Element> = element;
  if (known !== undefined) {
    return known;
  }
  let zoom = 1;
  for (let at: Element | null = element; at; at = at.parentElement) {
    zoom *= Number(getComputedStyle(at).getPropertyValue("zoom")) || 1;
  }
  return zoom;
}
const nameOf = ({ selector }: FrameStyle["frame"]): string => JSON.stringify(selector);

export function openTheme({ host, root, sheet, look: first, read, signal }: Given) {
  const inFrames = new Map<string, PageStyle>();
  let look = first;
  let worn = "";

  function dress(): void {
    const { style: here, isDeclared, frame, isPicture, grounds } = readPageStyle(host);
    const inFrame = frame && !isDeclared ? inFrames.get(nameOf(describeFrame(frame))) : undefined;
    const zoomAround = zoomOf(host.parentElement ?? document.documentElement);
    const style = inFrame ?? here;
    const lines = lookOn({ style, scheme: schemeSeen(style, isPicture), grounds }, look);
    const ofHost = rule(":host", { ...lines, zoom: `${1 / zoomAround} !important` });
    const next = `${ofHost}\n${style.isFromRight ? onTheLeft : ""}`;
    if (next !== worn) {
      worn = next;
      sheet.replaceSync(next);
    }
    read(here);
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
