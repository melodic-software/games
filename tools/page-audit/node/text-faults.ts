import type { CheckedText } from "./generated/checked-text.ts";

type FaultKind = CheckedText["faults"][number]["kind"];

export interface TextFault {
  readonly kind: FaultKind;
  readonly text: string;
  /** The element and what it stands in, as CSS would name them. */
  readonly where: string;
  /** What the words lie over or under, or run past. */
  readonly other?: string;
  /** How far it is off. 0 when that is no question of pixels. */
  readonly pixels: number;
}

interface Translation {
  readonly testLanguage: string;
  readonly wordPattern: RegExp;
}

/**
 * Looks at every word that can be seen now, also inside components. It runs in the page, so it can use
 * nothing from outside but what it is given. It measures boxes and never compares pictures, so it needs no graphics card.
 */
export function findTextFaults({ testLanguage, wordPattern }: Translation): TextFault[] {
  const slack = 1;
  const levelsDescribed = 3;
  const wholeInPercent = 100;
  const leastSolidAlpha = 0.5;
  const sharesAcross = [0.04, 0.27, 0.5, 0.73, 0.96];
  const sharesDown = [0.1, 0.5, 0.9];
  const spokenAttributes = ["aria-label", "aria-valuetext", "title", "placeholder", "alt"];
  const breaksInsideWords =
    /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;
  const faults: TextFault[] = [];

  interface Box {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  }
  interface Line extends Box {
    readonly words: number;
  }
  interface Word {
    readonly word: string;
    readonly boxes: readonly Box[];
  }
  interface Said {
    readonly node: Element;
    readonly text: string;
    readonly toTranslate: string;
    readonly lines: readonly Line[];
    readonly tornWithoutDash: readonly string[];
    readonly roller: Element | undefined;
  }

  const styles = new Map<Element, CSSStyleDeclaration>();
  function styleOf(node: Element): CSSStyleDeclaration {
    const style = styles.get(node) ?? getComputedStyle(node);
    styles.set(node, style);
    return style;
  }
  const above = (node: Element | Text): Element | undefined => {
    const root = node.getRootNode();
    return (
      node.assignedSlot ??
      node.parentElement ??
      (root instanceof ShadowRoot ? root.host : undefined)
    );
  };
  function* upFrom(node: Element): Generator<Element> {
    for (let here: Element | undefined = node; here; here = above(here)) {
      yield here;
    }
  }
  const isIn = (node: Element, outer: Element): boolean =>
    upFrom(node).some((one) => one === outer);
  const buttonAround = (node: Element): Element | undefined =>
    upFrom(node).find((one) => one.matches("button, a, label, [role=button]"));

  const roots: (Document | ShadowRoot)[] = [document];
  const everything: Element[] = [];
  for (const root of roots) {
    for (const node of root.querySelectorAll("*")) {
      everything.push(node);
      if (node.shadowRoot) {
        roots.push(node.shadowRoot);
      }
    }
  }
  const dialog = everything.filter((node) => node.matches("dialog:modal")).at(-1);

  const isSeen = (node: Element): boolean => {
    const withBox = upFrom(node).find((one) => styleOf(one).display !== "contents") ?? node;
    return (
      withBox.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      (!dialog || isIn(node, dialog))
    );
  };

  const describe = (node: Element): string =>
    [...upFrom(node)]
      .slice(0, levelsDescribed)
      .map((one) => [one.localName, ...one.classList].join("."))
      .reverse()
      .join(" > ");
  const say = (
    kind: FaultKind,
    {
      node,
      text,
      other,
      pixels = 0,
    }: { node: Element; text: string; other?: Element; pixels?: number },
  ): void => {
    faults.push({
      kind,
      text: text.trim(),
      where: describe(node),
      ...(other && { other: describe(other) }),
      pixels: Math.round(pixels),
    });
  };

  const alphaOf = (color: string): number => {
    const [, alpha] = /(?:\/|,[^,]+,[^,]+,)\s*([\d.]+%?)\)$/.exec(color) ?? [];
    return alpha === undefined
      ? 1
      : Number.parseFloat(alpha) / (alpha.endsWith("%") ? wholeInPercent : 1);
  };
  const isSolid = (node: Element): boolean => {
    const { backgroundColor, backgroundImage } = styleOf(node);
    return (
      ["img", "canvas", "video"].includes(node.localName) ||
      alphaOf(backgroundColor) >= leastSolidAlpha ||
      backgroundImage !== "none"
    );
  };
  const isPainted = (node: Element): boolean => {
    const { backgroundColor, boxShadow, borderTopWidth, borderLeftWidth } = styleOf(node);
    return (
      isSolid(node) ||
      alphaOf(backgroundColor) > 0 ||
      boxShadow !== "none" ||
      Number.parseFloat(borderTopWidth) + Number.parseFloat(borderLeftWidth) > 0
    );
  };
  const scaleOf = (node: Element): { readonly across: number; readonly down: number } => {
    const { width, height } = node.getBoundingClientRect();
    const { offsetWidth = node.clientWidth, offsetHeight = node.clientHeight } =
      node as Partial<HTMLElement>;
    return {
      across: offsetWidth > 0 ? width / offsetWidth : 1,
      down: offsetHeight > 0 ? height / offsetHeight : 1,
    };
  };
  const insideOf = (node: Element): Box => {
    const { left, top } = node.getBoundingClientRect();
    const { across, down } = scaleOf(node);
    const [x, y] = [left + node.clientLeft * across, top + node.clientTop * down];
    return {
      left: x,
      right: x + node.clientWidth * across,
      top: y,
      bottom: y + node.clientHeight * down,
    };
  };
  const windowBox: Box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const shared = (one: Box, other: Box): Box => ({
    left: Math.max(one.left, other.left),
    right: Math.min(one.right, other.right),
    top: Math.max(one.top, other.top),
    bottom: Math.min(one.bottom, other.bottom),
  });
  const least = ({ left, right, top, bottom }: Box): number => Math.min(right - left, bottom - top);
  const middleOf = ({ left, right, top, bottom }: Box): [number, number] => [
    (left + right) / 2,
    (top + bottom) / 2,
  ];
  const outOf = (inner: Box, outer: Box) => ({
    across: Math.max(outer.left - inner.left, inner.right - outer.right),
    down: Math.max(outer.top - inner.top, inner.bottom - outer.bottom),
  });

  const hasGradientToSeeThrough = (node: Element): boolean =>
    styleOf(node)
      .backgroundImage.split(/, (?=[\w-]*(?:gradient|url|image-set)\()/)
      .every((layer) =>
        (layer.match(/\w+\([^()]*\)/g) ?? []).some((color) => alphaOf(color) < leastSolidAlpha),
      );
  const isLookedThrough = (node: Element): boolean => {
    const { width, height } = visualViewport as VisualViewport;
    const beside = outOf(
      { left: 0, top: 0, right: width, bottom: height },
      node.getBoundingClientRect(),
    );
    const { backgroundColor, opacity, pointerEvents } = styleOf(node);
    return (
      Math.max(beside.across, beside.down) <= slack &&
      (Number(opacity) < leastSolidAlpha ||
        (alphaOf(backgroundColor) < leastSolidAlpha &&
          (node.localName === "canvas" ||
            pointerEvents === "none" ||
            hasGradientToSeeThrough(node))))
    );
  };
  const lookedThrough = new Set(everything.filter(isLookedThrough));

  const isInline = (node: Element): boolean =>
    ["inline", "contents"].includes(styleOf(node).display);
  const isRolling = (node: Element): boolean =>
    /auto|scroll/.test(`${styleOf(node).overflowX} ${styleOf(node).overflowY}`);
  const standsForWindow = (node: Element): boolean =>
    node === document.documentElement ||
    (node === document.body && styleOf(document.documentElement).overflowX === "visible");
  const isHiding = (node: Element): boolean =>
    !(isInline(node) || standsForWindow(node)) &&
    `${styleOf(node).overflowX} ${styleOf(node).overflowY}` !== "visible visible";

  function* hidingBoxesOf(node: Element): Generator<Element> {
    let position = "static";
    for (const outer of upFrom(node)) {
      const style = styleOf(outer);
      const isPlacedInIt = style.position !== "static" || style.transform !== "none";
      if (position === "absolute" && !isPlacedInIt) {
        continue;
      }
      if (isHiding(outer)) {
        yield outer;
      }
      position = style.position;
      if (position === "fixed") {
        return;
      }
    }
  }

  function wordsIn(text: Text, scale: number): Word[] {
    const size = Number.parseFloat(styleOf(above(text) as Element).fontSize) * scale;
    const range = document.createRange();
    return [...text.data.matchAll(/\S+/gu)].map((match) => {
      range.setStart(text, match.index);
      range.setEnd(text, match.index + match[0].length);
      const boxes = [...range.getClientRects()].map(({ left, right, top, bottom }) => {
        const roomAroundLetters = Math.max(0, (bottom - top - size) / 2);
        return { left, right, top: top + roomAroundLetters, bottom: bottom - roomAroundLetters };
      });
      return { word: match[0], boxes };
    });
  }

  const isRead = (holder: Element | undefined): holder is Element =>
    holder !== undefined &&
    !/^(script|style|title|noscript|option|textarea)$/.test(holder.localName) &&
    isSeen(holder);

  function textsByBlock(): Map<Element, Text[]> {
    const texts = new Map<Element, Text[]>();
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode as Text;
        const holder = above(text);
        if (/\S/.test(text.data) && isRead(holder)) {
          const block = upFrom(holder).find((one) => !isInline(one)) ?? holder;
          texts.set(block, [...(texts.get(block) ?? []), text]);
        }
      }
    }
    return texts;
  }

  function linesOf(boxes: readonly Box[]): Line[] {
    const lines: Line[] = [];
    for (const box of boxes) {
      const last = lines.at(-1);
      const isSameLine = last && box.top < last.bottom && box.bottom > last.top;
      if (isSameLine) {
        lines[lines.length - 1] = {
          left: Math.min(last.left, box.left),
          right: Math.max(last.right, box.right),
          top: Math.min(last.top, box.top),
          bottom: Math.max(last.bottom, box.bottom),
          words: last.words + 1,
        };
      } else {
        lines.push({ ...box, words: 1 });
      }
    }
    return lines;
  }

  const isTornWithoutDash = ({ word, boxes }: Word): boolean =>
    new Set(boxes.map(({ top }) => Math.round(top))).size > 1 &&
    !(/[-\u00ad/\u2013\u2014]/.test(word) || breaksInsideWords.test(word));

  const isToBeTranslated = (node: Element): boolean =>
    !upFrom(node).some((one) => one.getAttribute("translate") === "no");
  const joined = (texts: readonly Text[]): string => texts.map(({ data }) => data.trim()).join(" ");

  const readAll = (): Said[] =>
    [...textsByBlock()].map(([node, texts]) => {
      const { down } = scaleOf(node);
      const words = texts.flatMap((text) => wordsIn(text, down));
      return {
        node,
        text: joined(texts),
        toTranslate: joined(texts.filter((text) => isToBeTranslated(above(text) as Element))),
        lines: linesOf(words.flatMap(({ boxes }) => boxes)),
        tornWithoutDash: words.filter(isTornWithoutDash).map(({ word }) => word),
        roller: upFrom(node).find(isRolling),
      };
    });

  const isOnlySpoken = ({ node, lines }: Said): boolean =>
    [...hidingBoxesOf(node)].some(
      ({ clientWidth, clientHeight }) => Math.min(clientWidth, clientHeight) <= slack,
    ) || lines.every(({ right, bottom }) => right < -innerWidth || bottom < -innerHeight);

  function findCut({ node, text, lines }: Said): void {
    let canRollDown = false;
    let off = 0;
    const judge = (box: Box): void => {
      for (const line of lines) {
        const { across, down } = outOf(line, box);
        off = Math.max(off, across, canRollDown ? 0 : down);
      }
    };
    for (const outer of hidingBoxesOf(node)) {
      canRollDown ||= /auto|scroll/.test(styleOf(outer).overflowY);
      judge(insideOf(outer));
    }
    canRollDown ||= document.documentElement.scrollHeight > innerHeight + slack;
    judge(windowBox);
    if (off > slack) {
      say("cut", { node, text, pixels: off });
    }
  }

  function* boxesUpToEdge(node: Element): Generator<Element> {
    for (const outer of upFrom(node)) {
      if (isHiding(outer) || standsForWindow(outer)) {
        return;
      }
      yield outer;
      if (isPainted(outer)) {
        return;
      }
    }
  }

  function findSpill({ node, text, lines }: Said): void {
    const off = [...boxesUpToEdge(node)]
      .filter((outer) => outer === node || isPainted(outer))
      .map((outer) => {
        const offs = lines.map((line) => outOf(line, outer.getBoundingClientRect()));
        const hasEdge = isPainted(outer);
        return Math.max(...offs.map(({ across, down }) => Math.max(across, hasEdge ? down : 0)));
      })
      .find((most) => most > slack);
    if (off !== undefined) {
      say("spill", { node, text, pixels: off });
    }
  }

  function findPastKey({ node, text, lines }: Said): void {
    const button = buttonAround(node);
    for (const drawn of button?.parentElement?.children ?? []) {
      const isKeyBesideWords =
        drawn !== button && styleOf(drawn).position === "absolute" && !drawn.textContent;
      if (!isKeyBesideWords || !isSolid(drawn) || !isSeen(drawn)) {
        continue;
      }
      const box = drawn.getBoundingClientRect();
      const off = Math.max(
        0,
        ...lines
          .filter((line) => {
            const both = shared(line, box);
            const [x, y] = middleOf(both);
            return least(both) > (line.bottom - line.top) / 2 && !hiderAt(node, x, y);
          })
          .map((line) => outOf(line, box).across),
      );
      if (off > slack) {
        say("spill", { node, text, other: drawn, pixels: off });
        return;
      }
    }
  }

  function findLonely({ node, text, lines }: Said): void {
    const hasRoomForTwo = lines.some(({ words }) => words > 1);
    const endsWithOne = lines.length > 1 && lines.at(-1)?.words === 1;
    if (hasRoomForTwo && endsWithOne && !breaksInsideWords.test(text)) {
      say("lonely-word", { node, text });
    }
  }

  function stackAt(x: number, y: number, root: Document | ShadowRoot = document): Element[] {
    const own = root.elementsFromPoint(x, y).filter((one) => one.getRootNode() === root);
    return [...new Set(own)].flatMap((one) =>
      one.shadowRoot ? [...stackAt(x, y, one.shadowRoot), one] : [one],
    );
  }
  function hiderAt(node: Element, x: number, y: number): Element | undefined {
    for (const one of stackAt(x, y)) {
      if (isIn(one, node) || isIn(node, one)) {
        return undefined;
      }
      if (isSolid(one) && !lookedThrough.has(one)) {
        return one;
      }
    }
    return undefined;
  }
  function inView(node: Element, box: Box): Box {
    let seen = shared(box, windowBox);
    for (const outer of hidingBoxesOf(node)) {
      seen = shared(seen, insideOf(outer));
    }
    return seen;
  }

  const opensForMoment = (node: Element): boolean =>
    upFrom(node).some((one) => one.matches("dialog, [popover], [role=menu], [role=tooltip]"));

  function findCovered({ node, text, lines, roller }: Said): void {
    const button = buttonAround(node);
    const boxes = button ? [...lines, button.getBoundingClientRect()] : lines;
    for (const box of boxes) {
      const seen = inView(node, box);
      if (least(seen) <= 2 * slack) {
        continue;
      }
      const hiders = sharesAcross.flatMap((across) =>
        sharesDown.map((down) =>
          hiderAt(
            button ?? node,
            seen.left + (seen.right - seen.left) * across,
            seen.top + (seen.bottom - seen.top) * down,
          ),
        ),
      );
      const isHeadOfSameList = (one: Element): boolean => roller !== undefined && isIn(one, roller);
      const foreign = hiders.filter(
        (one) => one && !isHeadOfSameList(one) && (!opensForMoment(one) || opensForMoment(node)),
      );
      if (foreign.length > 0 && foreign.length < hiders.length) {
        const [hider] = foreign as [Element];
        say("covered", { node, text, other: hider, pixels: least(seen) });
        return;
      }
    }
  }

  const isStuck = (node: Element): boolean =>
    upFrom(node).some((one) => styleOf(one).position === "sticky");

  const reachablePart = (node: Element, box: Box): Box =>
    [...hidingBoxesOf(node)]
      .filter((outer) => !isRolling(outer))
      .reduce((seen, outer) => shared(seen, insideOf(outer)), box);

  const staysWhileListRolls = (one: Said, other: Said): boolean =>
    one.roller !== other.roller || isStuck(one.node) || isStuck(other.node);

  function overlapOf(one: Said, other: Said): Box | undefined {
    const area = one.lines
      .flatMap((line) => other.lines.map((second) => shared(line, second)))
      .filter((box) => least(box) > 2 * slack)
      .map((box) => reachablePart(one.node, reachablePart(other.node, box)))
      .find((box) => least(box) > 2 * slack);
    if (!area || staysWhileListRolls(one, other)) {
      return undefined;
    }
    const [x, y] = middleOf(area);
    const isInWindow = least(inView(one.node, area)) > 0;
    const isOneHidden = isInWindow && (hiderAt(one.node, x, y) || hiderAt(other.node, x, y));
    return isOneHidden ? undefined : area;
  }

  function findOverlaps(all: readonly Said[]): void {
    for (const [index, one] of all.entries()) {
      for (const other of all.slice(index + 1)) {
        const area = overlapOf(one, other);
        if (area) {
          say("overlap", {
            node: one.node,
            text: `${one.text} / ${other.text}`,
            other: other.node,
            pixels: least(area),
          });
        }
      }
    }
  }

  function findCutFields(): void {
    const pen = document.createElement("canvas").getContext("2d");
    for (const field of everything.filter((node) => node instanceof HTMLInputElement)) {
      const words = field.value || field.placeholder;
      const hasNoWords = /^(checkbox|radio|range|color)$/.test(field.type);
      const isWrittenIn = field.matches(":focus");
      if (!pen || !words || hasNoWords || isWrittenIn || !isSeen(field)) {
        continue;
      }
      const {
        fontWeight,
        fontSize,
        fontFamily,
        letterSpacing,
        wordSpacing,
        paddingLeft,
        paddingRight,
      } = styleOf(field);
      Object.assign(pen, {
        font: `${fontWeight} ${fontSize} ${fontFamily}`,
        letterSpacing,
        wordSpacing,
      });
      const room =
        field.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
      const off = pen.measureText(words).width - room;
      if (off > slack) {
        say("cut", { node: field, text: words, pixels: off });
      }
    }
  }

  function hasWordsOutsideBrackets(text: string): boolean {
    let rest = text;
    while (/\[[^[\]]*\]/.test(rest)) {
      rest = rest.replaceAll(/\[[^[\]]*\]/g, " ");
    }
    const colorCode = /#[0-9a-f]{3,8}\b/gi;
    return wordPattern.test(rest.replaceAll(colorCode, " "));
  }

  function findLoose(all: readonly Said[]): void {
    for (const { node, text, toTranslate } of all) {
      if (hasWordsOutsideBrackets(toTranslate)) {
        say("loose-word", { node, text });
      }
    }
    for (const node of everything.filter((one) => isSeen(one) && isToBeTranslated(one))) {
      for (const name of spokenAttributes) {
        const text = node.getAttribute(name) ?? "";
        if (hasWordsOutsideBrackets(text)) {
          say("loose-word", { node, text: `${name}: ${text}` });
        }
      }
    }
  }

  const everythingFoundAtPoints = new CSSStyleSheet();
  everythingFoundAtPoints.replaceSync("* { pointer-events: auto !important }");
  for (const root of roots) {
    root.adoptedStyleSheets.push(everythingFoundAtPoints);
  }
  try {
    const all = readAll();
    const seen = all.filter((said) => !isOnlySpoken(said));
    for (const said of seen) {
      findCut(said);
      findSpill(said);
      findPastKey(said);
      findLonely(said);
      findCovered(said);
      for (const word of said.tornWithoutDash) {
        say("split-word", { node: said.node, text: word });
      }
    }
    findOverlaps(seen);
    findCutFields();
    if (document.documentElement.lang === testLanguage) {
      findLoose(all);
    }
  } finally {
    for (const root of roots) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (one) => one !== everythingFoundAtPoints,
      );
    }
  }
  return faults;
}
