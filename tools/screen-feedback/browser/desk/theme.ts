import type { FrameStyle } from "../../core/contracts.ts";
import { declarationsOf, type Lines, lookOn } from "../../core/look.ts";
import type { Look } from "../../core/look-rules.ts";
import { type PageStyle, type Scheme, schemeOf } from "../../core/page-colors.ts";
import type { PageSeen } from "../../core/theme-colors.ts";
import { describeFrame } from "../surface/describe.ts";
import { readPageStyle, watchPageStyle } from "../surface/page-style.ts";

const rule = (selector: string, lines: Lines): string => `${selector} { ${declarationsOf(lines)} }`;

function schemeSeen({ ground }: PageStyle, isPicture: boolean): Scheme {
  if (ground) {
    return schemeOf(ground);
  }
  const isLight = matchMedia("(prefers-color-scheme: light)").matches;
  return isPicture || !isLight ? "dark" : "light";
}

export const pageAtStart: PageSeen = { style: {}, colorScheme: "light" };

const onTheLeft = `@media (width >= 480px) { ${rule(".desk", { right: "auto", left: "12px" })} }`;

interface Given {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly sheet: CSSStyleSheet;
  readonly look: Look;
  readonly read: (style: PageStyle) => void;
  readonly pageChanged: () => void;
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

export function openTheme({ host, root, sheet, look: first, read, pageChanged, signal }: Given) {
  const inFrames = new Map<string, PageStyle>();
  let look = first;
  let worn = "";
  let seen: PageSeen = pageAtStart;

  function dress(): void {
    const { style: here, isDeclared, frame, isPicture, grounds } = readPageStyle(host);
    const inFrame = frame && !isDeclared ? inFrames.get(nameOf(describeFrame(frame))) : undefined;
    const zoomAround = zoomOf(host.parentElement ?? document.documentElement);
    const style = inFrame ?? here;
    const before = seen;
    const now = { style, colorScheme: schemeSeen(style, isPicture), grounds };
    if (JSON.stringify(now) !== JSON.stringify(before)) {
      seen = now;
    }
    const lines = lookOn(seen, look);
    const ofHost = rule(":host", { ...lines, zoom: `${1 / zoomAround} !important` });
    const next = `${ofHost}\n${style.isFromRight ? onTheLeft : ""}`;
    if (next !== worn) {
      worn = next;
      sheet.replaceSync(next);
    }
    read(here);
    if (seen !== before && before !== pageAtStart) {
      pageChanged();
    }
  }
  watchPageStyle(dress, { tool: root, signal });
  dress();
  return {
    pageSeen: (): PageSeen => seen,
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
