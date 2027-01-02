export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface Item {
  readonly name: string;
  readonly faces: readonly Box[];
  readonly box: Box;
  readonly edge?: Box;
  readonly ink?: Box;
  readonly line?: number;
  readonly middle?: number;
  readonly size?: number;
}
export interface Row {
  readonly id: string;
  readonly key: string;
  readonly says: readonly string[];
  readonly items: readonly Item[];
}

const around = (boxes: readonly Box[]): Box | undefined =>
  boxes.length === 0
    ? undefined
    : {
        left: Math.min(...boxes.map(({ left }) => left)),
        top: Math.min(...boxes.map(({ top }) => top)),
        right: Math.max(...boxes.map(({ right }) => right)),
        bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
      };
const plain = ({ left, top, right, bottom }: Box): Box => ({ left, top, right, bottom });
const isClear = (color: string): boolean =>
  color === "transparent" || /(,\s*0|\/\s*0%?)\)$/.test(color);
const isSeen = (one: Element): boolean => {
  const { width, height } = one.getBoundingClientRect();
  return (
    Math.min(width, height) >= 1 &&
    !one.closest(".unseen") &&
    one.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  );
};
const shadowsOf = (one: Element): Box[] =>
  getComputedStyle(one)
    .boxShadow.split(/,(?![^(]*\))/)
    .filter((each) => each.includes("px"))
    .flatMap((each) => {
      const [x = 0, y = 0, blur = 0, spread = 0] = [
        ...each.replace(/\w+\(.*\)/, "").matchAll(/(-?[\d.]+)px/g),
      ].map(([, size]) => Number(size));
      const color = /\w+\(.*\)/.exec(each)?.[0] ?? "";
      if (isClear(color) || blur > 1) {
        return [];
      }
      const { left, top, right, bottom } = one.getBoundingClientRect();
      return each.includes("inset")
        ? [{ left, top, right, bottom }]
        : [
            {
              left: left + x - spread,
              top: top + y - spread,
              right: right + x + spread,
              bottom: bottom + y + spread,
            },
          ];
    });
const hasBody = (one: Element): boolean => {
  const { backgroundColor, backgroundImage, borderTopWidth, borderTopStyle, outlineStyle } =
    getComputedStyle(one);
  return (
    !isClear(backgroundColor) ||
    backgroundImage !== "none" ||
    (borderTopStyle !== "none" && Number.parseFloat(borderTopWidth) > 0) ||
    outlineStyle === "solid"
  );
};
const edgeOf = (one: Element): Box | undefined => {
  const shadows = shadowsOf(one);
  if (hasBody(one) || shadows.length > 0) {
    return around([plain(one.getBoundingClientRect()), ...shadows]);
  }
  return around([...one.children].filter(isSeen).flatMap((each) => edgeOf(each) ?? []));
};
const facesIn = (one: Element): Element[] =>
  hasBody(one) || shadowsOf(one).length > 0
    ? [one]
    : [...one.children].filter(isSeen).flatMap(facesIn);
const isInFront = (one: Element): boolean => {
  const { left, top, width, height } = one.getBoundingClientRect();
  const root = one.getRootNode() as ShadowRoot;
  const front = root.elementFromPoint(left + width / 2, top + height / 2);
  return front !== null && (one.contains(front) || front.contains(one));
};
const isNearMenu = (one: Element): boolean => {
  const { left, bottom, width } = one.getBoundingClientRect();
  const root = one.getRootNode() as ShadowRoot;
  return [6, 14].some((far) => {
    const menu = root.elementFromPoint(left + width / 2, bottom + far)?.closest("[role=menu]");
    return menu !== undefined && menu !== null && !menu.contains(one);
  });
};
const isRead = (node: Node): boolean =>
  node.textContent?.trim() !== "" &&
  node.parentElement !== null &&
  isSeen(node.parentElement) &&
  !node.parentElement.closest("svg, style");
const textsOf = (one: Element): Node[] => {
  const walk = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
  const all: Node[] = [];
  while (walk.nextNode()) {
    all.push(walk.currentNode);
  }
  return all.filter(isRead);
};
const wordsOf = (node: Node): { box: Box; line: number; middle: number; size: number } => {
  const range = document.createRange();
  range.selectNodeContents(node);
  const box = plain(range.getClientRects()[0] ?? range.getBoundingClientRect());
  const style = getComputedStyle(node.parentElement as Element);
  const pen = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  pen.font = [style.fontWeight, style.fontSize, style.fontFamily].join(" ");
  const { fontBoundingBoxDescent, actualBoundingBoxAscent } = pen.measureText("H");
  const line = box.bottom - fontBoundingBoxDescent;
  return {
    box,
    line,
    middle: line - actualBoundingBoxAscent / 2,
    size: Number.parseFloat(style.fontSize),
  };
};
const nameOf = (one: Element): string =>
  (one.getAttribute("aria-label") || one.textContent || one.getAttribute("class") || one.localName)
    .trim()
    .replaceAll(/\s+/g, " ")
    .slice(0, 28);
const itemOf = (one: Element): Item => {
  const words = textsOf(one).map(wordsOf);
  const icons = [one, ...one.querySelectorAll("svg, canvas, img")]
    .filter((each) => each.matches("svg, canvas, img") && isSeen(each))
    .map((each) => plain(each.getBoundingClientRect()));
  const edge = edgeOf(one);
  const ink = around([...icons, ...words.map(({ box }) => box)]);
  const [first] = words;
  const faces = facesIn(one).filter(
    (face) =>
      face.matches("button, a, input, .number") &&
      !face.matches(":focus") &&
      isInFront(face) &&
      !isNearMenu(face),
  );
  return {
    name: nameOf(one),
    faces: faces.map((face) => plain(face.getBoundingClientRect())),
    box: plain(one.getBoundingClientRect()),
    ...(edge && { edge }),
    ...(ink && { ink }),
    ...(first && { line: first.line, middle: first.middle, size: first.size }),
  };
};
const childrenOf = (one: Element): Element[] =>
  [...one.children].flatMap((each) => {
    const { display, position } = getComputedStyle(each);
    if (display === "contents") {
      return childrenOf(each);
    }
    return isSeen(each) && !["absolute", "fixed"].includes(position) ? [each] : [];
  });
const keys = "button, a[href], input, textarea, select, summary, [role=slider], [role=radiogroup]";
const isBeside = (one: Element, other: Element): boolean => {
  const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
  const shared = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const isApart = a.left >= b.right - 2 || b.left >= a.right - 2;
  return isApart && shared > Math.min(a.height, b.height) / 2;
};
const linesOf = (all: readonly Element[]): Element[][] => {
  const lines: Element[][] = [];
  for (const one of all) {
    const line = lines.find((others) => others.every((other) => isBeside(one, other)));
    if (line) {
      line.push(one);
    } else {
      lines.push([one]);
    }
  }
  const leftOf = (one: Element): number => one.getBoundingClientRect().left;
  return lines.map((line) => line.sort((one, other) => leftOf(one) - leftOf(other)));
};
const spread = (all: readonly number[]): number =>
  all.length < 2 ? 0 : Math.max(...all) - Math.min(...all);
const each = (items: readonly Item[], read: (item: Item) => number | undefined): string =>
  items.map((item) => `${item.name} ${read(item)?.toFixed(1) ?? "-"}`).join(" | ");
const middleOf = ({ edge, box, ink, middle }: Item): number => {
  const seen = edge ?? ink ?? box;
  return edge || middle === undefined ? (seen.top + seen.bottom) / 2 : middle;
};
const gapsOf = (items: readonly Item[]): number[] =>
  items.slice(1).map((item, at) => {
    const before = items[at] as Item;
    return (item.edge ?? item.box).left - (before.edge ?? before.box).right;
  });
const faultsOf = (items: readonly Item[]): string[] => {
  const painted = items.filter(({ edge }) => edge);
  const lines = items.flatMap(({ line }) => line ?? []);
  const found: [string, number, string][] = [
    ["BOX MIDDLE", spread(items.map(({ box }) => (box.top + box.bottom) / 2)), ""],
    ["SEEN MIDDLE", spread(items.map(middleOf)), each(items, middleOf)],
    [
      "UPPER EDGE",
      spread(painted.map(({ edge }) => edge?.top ?? 0)),
      each(painted, (one) => one.edge?.top),
    ],
    [
      "LOWER EDGE",
      spread(painted.map(({ edge }) => edge?.bottom ?? 0)),
      each(painted, (one) => one.edge?.bottom),
    ],
    ["BASELINE", spread(lines), each(items, ({ line }) => line)],
    [
      "GAPS",
      spread(gapsOf(items)),
      gapsOf(items)
        .map((gap) => gap.toFixed(1))
        .join(", "),
    ],
  ];
  return found
    .filter(([, size]) => size > 0.5)
    .map(([kind, size, all]) => `${kind} ${size.toFixed(1)}${all && ` (${all})`}`);
};
const faultsInside = (one: Element): string[] => {
  const { box, ink, edge, middle } = itemOf(one);
  const icon = [...one.querySelectorAll("svg")].find(isSeen)?.getBoundingClientRect();
  if (!ink || box.bottom - box.top > 60) {
    return [];
  }
  const found: [string, number][] = [
    ["ICON BESIDE WORDS", icon && middle !== undefined ? (icon.top + icon.bottom) / 2 - middle : 0],
    ["WORDS IN KEY, DOWN", middle === undefined ? 0 : middle - (box.top + box.bottom) / 2],
    ["ICON IN KEY, DOWN", icon ? (icon.top + icon.bottom - box.top - box.bottom) / 2 : 0],
    ["INK IN KEY, RIGHT", edge ? (ink.left + ink.right - box.left - box.right) / 2 : 0],
  ];
  return found
    .filter(([, size]) => Math.abs(size) > 0.5)
    .map(([kind, size]) => `${kind} ${size.toFixed(1)}`);
};
const pathOf = (one: Element): string =>
  [one.parentElement, one]
    .map((at) => at?.getAttribute("class")?.split(" ")[0] || at?.localName)
    .join(" > ");
const rowOf = (one: Element, id: string, line: readonly Element[], says: string[]): Row => {
  const items = line.map(itemOf);
  const kinds = says.map((words) => words.replaceAll(/[\d.-]+/g, "#").split(" (")[0]);
  const names = items.map(({ name }) => name.replaceAll(/\d+/g, "#")).slice(0, 4);
  return { id, key: [pathOf(one), names, kinds].join("; "), says, items };
};
const marksOf = (one: HTMLElement, all: Map<string, Element>): string => {
  one.dataset.row ??= String(Math.random()).slice(2, 10);
  all.set(one.dataset.row, one);
  return one.dataset.row;
};
const windowsOf = (root: ShadowRoot): HTMLElement[] =>
  [
    ...root.querySelectorAll<HTMLElement>(
      ".desk, .own-window, .page-lists, [role=dialog], [role=menu], .callout",
    ),
  ].filter(isSeen);
const isInView = (one: Element, frame: Box): boolean => {
  const { left, top, right, bottom } = one.getBoundingClientRect();
  return right > frame.left && left < frame.right && bottom > frame.top && top < frame.bottom;
};
const marginsOf = (one: HTMLElement): string[] => {
  const frame = one.getBoundingClientRect();
  const inside = [...one.querySelectorAll(`${keys}, h2, h3, p, .number, kbd`)]
    .filter((each) => isSeen(each) && isInView(each, frame))
    .flatMap((each) => edgeOf(each) ?? itemOf(each).ink ?? []);
  const all = around(inside);
  if (!all) {
    return [];
  }
  const size = [
    all.left - frame.left,
    frame.right - all.right,
    all.top - frame.top,
    frame.bottom - all.bottom,
  ].map((each) => each.toFixed(1));
  return [`MARGINS left ${size[0]}, right ${size[1]}, top ${size[2]}, bottom ${size[3]}`];
};
const nearOf = (one: HTMLElement, side: "left" | "right"): string[] => {
  const places = new Map<number, string>();
  for (const key of [...one.querySelectorAll(keys)].filter(isSeen)) {
    const edge = edgeOf(key);
    if (edge) {
      places.set(Math.round(edge[side] * 2) / 2, nameOf(key));
    }
  }
  const sorted = [...places].sort(([a], [b]) => a - b);
  return sorted.slice(1).flatMap(([at, name], index) => {
    const [before, other] = sorted[index] as [number, string];
    return at - before >= 1 && at - before <= 5
      ? [
          "NEARLY ONE LINE " +
            side +
            " " +
            (at - before) +
            ": " +
            other +
            " " +
            before +
            " | " +
            name +
            " " +
            at,
        ]
      : [];
  });
};
interface Drawn {
  readonly name: string;
  readonly box: Box;
  readonly sign?: number;
}
const drawnIn = (one: Element): Drawn[] => {
  const box = one.getBoundingClientRect();
  const isCard = one.matches(".theme-card, .file, .number");
  if (one.localName === "svg" || isCard || (hasBody(one) && box.height < 120)) {
    const shapes =
      one.localName === "svg"
        ? [...one.querySelectorAll("path, rect, circle, ellipse, line, polyline, polygon, use")]
        : [];
    const sign = Math.min(...shapes.map((shape) => shape.getBoundingClientRect().left));
    return [
      {
        name: nameOf(one.closest("button") ?? one),
        box: plain(box),
        ...(shapes.length > 0 ? { sign } : {}),
      },
    ];
  }
  const words = [...one.childNodes].filter((node) => node.nodeType === 3 && isRead(node));
  const all = [
    ...words.map((node) => ({ name: nameOf(one), box: wordsOf(node).box })),
    ...[...one.children].filter(isSeen).flatMap(drawnIn),
  ];
  const whole = around(all.map((drawn) => drawn.box));
  return whole && one.matches(".thread-row, .callout-head, header")
    ? [{ name: nameOf(one), box: whole }]
    : all;
};
const startsOf = (one: HTMLElement): string[] => {
  const frame = one.getBoundingClientRect();
  const isSeenThere = ({ box }: Drawn): boolean => {
    const front = (one.getRootNode() as ShadowRoot).elementFromPoint(
      (box.left + box.right) / 2,
      (box.top + box.bottom) / 2,
    );
    const isAsWideAsAll = box.left - frame.left <= 2 && frame.right - box.right <= 2;
    return front !== null && one.contains(front) && !isAsWideAsAll;
  };
  const lines: Drawn[][] = [];
  for (const drawn of [...one.children].filter(isSeen).flatMap(drawnIn).filter(isSeenThere)) {
    const line = lines.find((others) =>
      others.some(
        ({ box }) => Math.min(box.bottom, drawn.box.bottom) - Math.max(box.top, drawn.box.top) > 3,
      ),
    );
    if (line) {
      line.push(drawn);
    } else {
      lines.push([drawn]);
    }
  }
  const starts = lines.map((line) =>
    line.reduce((first, other) => (other.box.left < first.box.left ? other : first)),
  );
  const lefts = starts.map(({ box }) => box.left);
  const near = (one: number): number =>
    lefts.filter((other) => Math.abs(other - one) <= 0.5).length;
  const left = lefts.reduce((best, one) => (near(one) > near(best) ? one : best), lefts[0] ?? 0);
  const isInLine = ({ box, sign = box.left }: Drawn): boolean =>
    Math.abs(box.left - left) <= 0.5 || Math.abs(sign - left) <= 1;
  return starts
    .filter((one) => !isInLine(one) && one.box.left - left < 48)
    .map(
      ({ name, box }) =>
        `LEFT EDGE ${(box.left - left).toFixed(1)} (${name} ${box.left.toFixed(1)})`,
    );
};
const rowsIn = (root: ShadowRoot): Row[] => {
  const marked = new Map<string, Element>();
  const parents = [...root.querySelectorAll<HTMLElement>("*")].filter(
    (one) => isSeen(one) && !one.closest("button, svg") && one.children.length > 1,
  );
  const rows = parents.flatMap((one) =>
    linesOf(childrenOf(one))
      .filter((line) => line.length > 1)
      .map((line) => rowOf(one, marksOf(one, marked), line, faultsOf(line.map(itemOf)))),
  );
  const inside = [...root.querySelectorAll<HTMLElement>("button")]
    .filter(isSeen)
    .map((one) => rowOf(one, marksOf(one, marked), [one], faultsInside(one)));
  const frames = windowsOf(root).map((one) =>
    rowOf(
      one,
      marksOf(one, marked),
      [],
      [...marginsOf(one), ...startsOf(one), ...nearOf(one, "left"), ...nearOf(one, "right")],
    ),
  );
  return [...rows, ...inside, ...frames];
};
const parts = {
  facesIn,
  isNearMenu,
  isInFront,
  isBeside,
  around,
  plain,
  isClear,
  isSeen,
  shadowsOf,
  hasBody,
  edgeOf,
  isRead,
  textsOf,
  wordsOf,
  nameOf,
  itemOf,
  childrenOf,
  linesOf,
  spread,
  each,
  middleOf,
  gapsOf,
  faultsOf,
  faultsInside,
  pathOf,
  rowOf,
  marksOf,
  windowsOf,
  isInView,
  marginsOf,
  nearOf,
  drawnIn,
  startsOf,
  rowsIn,
};
const source = [
  `const keys = ${JSON.stringify(keys)}`,
  ...Object.entries(parts).map(([name, part]) => `const ${name} = ${part.toString()}`),
  "return rowsIn(root);",
].join(";\n");
export const readRows = { toString: () => `(root) => {${source}}` } as unknown as (
  root: ShadowRoot,
) => Row[];
