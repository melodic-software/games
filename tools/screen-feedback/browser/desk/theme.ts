import type { FrameStyle } from "../../core/contracts.ts";
import { declarationsOf, type Lines, lookOn } from "../../core/look.ts";
import type { Look } from "../../core/look-rules.ts";
import { type PageStyle, type Scheme, schemeOf } from "../../core/page-colors.ts";
import { readSelectors } from "../../core/selectors.ts";
import type { PageSeen } from "../../core/theme-colors.ts";
import { describeFrame } from "../surface/describe.ts";
import { type Reading, readPageStyle, watchPageStyle } from "../surface/page-style.ts";
import type { PageTrial } from "../surface/page-trial.ts";

const rule = (selector: string, lines: Lines): string => `${selector} { ${declarationsOf(lines)} }`;

function schemeSeen({ ground }: PageStyle, isPicture: boolean): Scheme {
  if (ground) {
    return schemeOf(ground);
  }
  const isLight = matchMedia("(prefers-color-scheme: light)").matches;
  return isPicture || !isLight ? "dark" : "light";
}

export const pageAtStart: PageSeen = { style: {}, colorScheme: "light" };

interface Given {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly sheet: CSSStyleSheet;
  readonly look: Look;
  readonly trial: PageTrial;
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
const nameOf = ({ selector }: FrameStyle["frame"]): string => readSelectors(selector).path ?? "";

export function openTheme(given: Given) {
  const { host, root, sheet, look: first, trial, read, pageChanged, signal } = given;
  const inFrames = new Map<string, PageStyle>();
  let look = first;
  let worn = "";
  let seen: PageSeen = pageAtStart;
  let last: { readonly page: Reading; readonly theme: string } | undefined;

  function pageNow(): Reading {
    const theme = trial.themeOfPage();
    if (!trial.isOn) {
      last = { page: readPageStyle(host), theme };
    } else if (last?.theme !== theme) {
      last = { page: trial.without(() => readPageStyle(host)), theme };
    }
    return last.page;
  }
  function dress(): void {
    const { style: here, isDeclared, frame, isPicture, grounds } = pageNow();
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
    if (ofHost !== worn) {
      worn = ofHost;
      sheet.replaceSync(ofHost);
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
