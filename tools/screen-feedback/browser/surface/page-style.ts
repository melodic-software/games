import {
  contrast,
  isColored,
  meanOf,
  over,
  type PageStyle,
  schemeOf,
} from "../../core/page-colors.ts";

const across = [0.06, 0.22, 0.4, 0.6, 0.78, 0.94];
const down = [0.05, 0.28, 0.52, 0.76, 0.95];
const mostElements = 60;
const restMilliseconds = 200;
const keys =
  "button, [role=button], input[type=submit], input[type=button], a[class*=btn], a[class*=button]";
// Why: a pale key still has a color of its own when it stands out from the ground.
const paleKey = { chroma: 0.02, contrast: 1.2 };
const fullKey = 2000;
const fontOfBrowser = /^"?Times/;
const linksOfBrowser = ["rgb(0, 0, 238)", "rgb(158, 158, 255)", "rgb(85, 26, 139)"];
const names = ["background", "text", "accent", "font", "radius"] as const;

const isSolid = (color: string): boolean => !/^transparent$|rgba\(|\/ /.test(color);
const colorsIn = (picture: string): string[] =>
  picture.match(/(?:rgba?|oklch|oklab|color|lab|lch)\([^()]*\)/g) ?? [];

function groundOfBrowser(): string {
  const { colorScheme } = getComputedStyle(document.documentElement);
  const isNight =
    colorScheme.includes("dark") &&
    (!colorScheme.includes("light") || matchMedia("(prefers-color-scheme: dark)").matches);
  return isNight ? "#121212" : "#ffffff";
}

interface Ground {
  readonly color: string;
  readonly owner: Element;
}
// Why: a root without a background gives the whole window that of the body, however short the body is.
function painterOfWindow({ documentElement: root, body }: Document): Element {
  const { backgroundColor, backgroundImage } = getComputedStyle(root);
  const isClear = backgroundImage === "none" && backgroundColor === "rgba(0, 0, 0, 0)";
  return isClear ? (body ?? root) : root;
}

function groundBehind(start: Element): Ground | undefined {
  const ofWindow = painterOfWindow(document);
  const veils: string[] = [];
  const seen = (color: string, owner: Element): Ground => ({
    color: veils.reduceRight((ground, veil) => over(veil, ground), over(color, "#ffffff")),
    owner,
  });
  for (let at: Element | null = start; at; at = at.parentElement) {
    if (at.matches("canvas, img, video, iframe")) {
      return undefined;
    }
    const painter = at === document.documentElement ? ofWindow : at;
    const { backgroundColor, backgroundImage } = getComputedStyle(painter);
    if (backgroundImage !== "none") {
      const colors = colorsIn(backgroundImage);
      return colors.length > 0 ? seen(meanOf(colors), painter) : undefined;
    }
    if (isSolid(backgroundColor)) {
      return seen(backgroundColor, painter);
    }
    veils.push(backgroundColor);
  }
  return seen(groundOfBrowser(), document.documentElement);
}

interface Seen {
  readonly ground?: Ground;
  readonly frame?: Element;
  readonly isPicture: boolean;
}
function lookAround(host: Element): Seen {
  const points = across.flatMap((x) => down.map((y) => [x * innerWidth, y * innerHeight] as const));
  const elements = points.flatMap(
    ([x, y]) => document.elementsFromPoint(x, y).find((element) => element !== host) ?? [],
  );
  const isMost = (count: number): boolean => count > points.length / 2;
  const frames = Map.groupBy(
    elements.filter((element) => element.localName === "iframe"),
    (frame) => frame,
  );
  const [frame] = [...frames.values()].find(({ length }) => isMost(length)) ?? [];
  const found = elements.filter((one) => one.localName !== "iframe").map(groundBehind);
  const grounds = found.filter((one) => one !== undefined);
  // Why: a large header can have more points than any other color, and the page is light all the same.
  const { dark = [], light = [] } = Object.groupBy(grounds, ({ color }) => schemeOf(color));
  const byColor = Map.groupBy(dark.length > light.length ? dark : light, ({ color }) => color);
  const [most] = [...byColor.values()].sort((one, other) => other.length - one.length);
  return {
    ...(most?.[0] && { ground: most[0] }),
    ...(frame && { frame }),
    isPicture: isMost(found.length - grounds.length),
  };
}

function isInView(element: Element): boolean {
  const { width, height, bottom, right, top, left } = element.getBoundingClientRect();
  return (
    width > 0 &&
    height > 0 &&
    bottom > 0 &&
    right > 0 &&
    top < innerHeight &&
    left < innerWidth &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  );
}
const inView = (selector: string): Element[] =>
  [...document.querySelectorAll(selector)].slice(0, mostElements).filter(isInView);

interface Key {
  readonly fill: string;
  readonly text: string;
  readonly corner: number;
}
function firstKey(ground: string): Key | undefined {
  const found = inView(keys).flatMap((element) => {
    const style = getComputedStyle(element);
    if (style.borderTopStyle === "outset" || style.backgroundImage !== "none") {
      return [];
    }
    const { width, height } = element.getBoundingClientRect();
    const fill = over(style.backgroundColor, ground);
    const size = Math.min(1, (width * height) / fullKey);
    const weight = contrast(fill, ground) * (isColored(fill) ? 3 : 1) * size;
    return [{ fill, text: style.color, corner: cornerOf(element, style), weight }];
  });
  const [first] = found.sort((one, other) => other.weight - one.weight);
  return first;
}
// Why: a key in a row of joined keys has no corners of its own: the row cuts them.
function cornerOf(
  { parentElement }: Element,
  { borderTopLeftRadius }: CSSStyleDeclaration,
): number {
  const own = Number.parseFloat(borderTopLeftRadius);
  const row = own === 0 && parentElement ? getComputedStyle(parentElement) : undefined;
  return row && row.overflowX !== "visible" ? Number.parseFloat(row.borderTopLeftRadius) : own;
}

type Declared = Readonly<Partial<Record<(typeof names)[number], string>>>;
function declaredOn(root: Element): Declared {
  const style = getComputedStyle(root);
  const said = names.map((name) => [name, style.getPropertyValue(`--feedback-${name}`).trim()]);
  return Object.fromEntries(said.filter(([, value]) => value));
}

type Accent = Pick<PageStyle, "accent" | "onAccent">;
function accentOf(asked: string, key: Key | undefined, ground: string): Accent {
  if (asked !== "auto") {
    return { accent: over(asked, ground) };
  }
  const { chroma, contrast: least } = paleKey;
  if (key && isColored(key.fill, chroma) && contrast(key.fill, ground) > least) {
    return { accent: key.fill, onAccent: over(key.text, key.fill) };
  }
  const link = colorOfLinks();
  return link ? { accent: over(link, ground) } : {};
}

interface Canvas {
  readonly ground: string;
  readonly isPlain: boolean;
  readonly painter: Element;
}
function styleOn({ ground, isPlain, painter }: Canvas, declared: Declared): PageStyle {
  const { color, accentColor, fontFamily } = getComputedStyle(painter);
  const key = firstKey(ground);
  const accent = accentOf(declared.accent ?? accentColor, key, ground);
  const font = declared.font ?? (fontOfBrowser.test(fontFamily) ? undefined : fontFamily);
  if (isPlain && !accent.accent && !font) {
    return {};
  }
  const corner = declared.radius ? Number.parseFloat(declared.radius) : key?.corner;
  return {
    text: over(declared.text ?? color, ground),
    ...accent,
    ...(font && { font }),
    ...(corner !== undefined && Number.isFinite(corner) && { corner }),
  };
}

function withAllAround(element: Element | undefined): Element[] {
  const all = new Set<Element>([document.documentElement, document.body].filter(Boolean));
  for (let at = element; at; at = at.parentElement ?? undefined) {
    all.add(at);
  }
  return [...all];
}

export interface Reading extends Seen {
  readonly style: PageStyle;
  /** The page wrote down for the tool how it looks. */
  readonly isDeclared: boolean;
  /** Whatever changes the look of these may change the look of the page. */
  readonly owners: readonly Element[];
}
/** How the page looks now. It only reads, so the page cannot notice. */
export function readPageStyle(host: Element): Reading {
  const seen = lookAround(host);
  const { documentElement: root, body } = document;
  const { color, owner = root } = seen.ground ?? {};
  const declared = declaredOn(root);
  const { background } = declared;
  const ground = background ? over(background, "#ffffff") : (color ?? "#ffffff");
  const isPlain = background === undefined && color === groundOfBrowser();
  const painter = owner === root ? (body ?? root) : owner;
  return {
    ...seen,
    owners: withAllAround(seen.ground?.owner),
    isDeclared: Object.keys(declared).length > 0,
    style: {
      ...(getComputedStyle(root).direction === "rtl" && { isFromRight: true }),
      ...((background || (color && !seen.isPicture)) && { ground }),
      ...styleOn({ ground, isPlain, painter }, declared),
    },
  };
}
const colorOfLinks = (): string | undefined =>
  inView("a[href]")
    .map((link) => getComputedStyle(link).color)
    .find((color) => isColored(color) && !linksOfBrowser.includes(color));

interface Watched {
  // Why: a style that a script changes in its sheet tells nobody. It is read when the person comes here.
  readonly tool: ShadowRoot;
  readonly signal: AbortSignal;
}
/** Calls when the page may look different from before. On a page that stands still nothing runs. */
export function watchPageStyle(changed: () => void, { tool, signal }: Watched) {
  let frame: number | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let last = -restMilliseconds;

  function read(): void {
    frame = undefined;
    last = performance.now();
    changed();
  }
  // Why: some pages write to their root in every frame. They are read a few times in a second, not sixty.
  function soon(): void {
    if (frame === undefined && rest === undefined) {
      const wait = Math.max(0, last + restMilliseconds - performance.now());
      rest = setTimeout(() => {
        rest = undefined;
        frame = requestAnimationFrame(read);
      }, wait);
    }
  }
  const changes = new MutationObserver(soon);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", soon, {
    signal,
  });
  for (const type of ["transitionend", "change", "resize"]) {
    addEventListener(type, soon, { capture: true, passive: true, signal });
  }
  // Why: that a style sheet has come is told to the document, not to the window.
  document.addEventListener("load", soon, { capture: true, signal });
  tool.addEventListener("pointermove", soon, { signal });
  signal.addEventListener("abort", () => {
    changes.disconnect();
    clearTimeout(rest);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
  });
  return {
    follow(owners: readonly Element[]): void {
      changes.disconnect();
      for (const owner of owners) {
        changes.observe(owner, { attributes: true });
      }
      if (document.head) {
        const all = {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
        };
        changes.observe(document.head, all);
      }
    },
  };
}
