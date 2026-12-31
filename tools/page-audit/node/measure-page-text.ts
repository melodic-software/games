import type { Box, WordBox } from "../core/text-boxes.ts";
import type {
  EdgeBound,
  HidingBound,
  KeyCandidate,
  MeasuredText,
} from "../core/text-fault-rules.ts";

export interface MeasuredPageText {
  readonly lang: string;
  readonly windowBox: Box;
  readonly windowRollsDown: boolean;
  readonly texts: readonly MeasuredText[];
}

export function measurePageText(): MeasuredPageText {
  const slack = 1;
  const levelsDescribed = 3;
  const wholeInPercent = 100;
  const leastSolidAlpha = 0.5;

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
  const ids = new Map<Element, number>(everything.map((node, index) => [node, index]));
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

  const boxOf = ({ left, right, top, bottom }: DOMRectReadOnly): Box => ({
    left,
    right,
    top,
    bottom,
  });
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

  function wordsIn(text: Text, scale: number): WordBox[] {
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
  const isToBeTranslated = (node: Element): boolean =>
    !upFrom(node).some((one) => one.getAttribute("translate") === "no");
  const joined = (texts: readonly Text[]): string => texts.map(({ data }) => data.trim()).join(" ");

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

  function keyBoxesFor(button: Element | undefined): KeyCandidate[] {
    const keys: KeyCandidate[] = [];
    for (const drawn of button?.parentElement?.children ?? []) {
      const isKeyBesideWords =
        drawn !== button && styleOf(drawn).position === "absolute" && !drawn.textContent;
      if (isKeyBesideWords && isSolid(drawn) && isSeen(drawn)) {
        keys.push({ otherWhere: describe(drawn), box: boxOf(drawn.getBoundingClientRect()) });
      }
    }
    return keys;
  }

  const texts: MeasuredText[] = [...textsByBlock()].map(([node, blockTexts]) => {
    const { down } = scaleOf(node);
    const button = buttonAround(node);
    const roller = upFrom(node).find(isRolling);
    const hidingBoxes: HidingBound[] = [...hidingBoxesOf(node)].map((outer) => ({
      box: insideOf(outer),
      rolls: isRolling(outer),
      rollsDown: /auto|scroll/.test(styleOf(outer).overflowY),
      clientWidth: outer.clientWidth,
      clientHeight: outer.clientHeight,
    }));
    const edgeBoxes: EdgeBound[] = [...boxesUpToEdge(node)]
      .filter((outer) => outer === node || isPainted(outer))
      .map((outer) => ({ box: boxOf(outer.getBoundingClientRect()), isPainted: isPainted(outer) }));
    return {
      nodeId: ids.get(node) ?? -1,
      where: describe(node),
      text: joined(blockTexts),
      toTranslate: joined(blockTexts.filter((text) => isToBeTranslated(above(text) as Element))),
      words: blockTexts.flatMap((text) => wordsIn(text, down)),
      rollerId: roller ? ids.get(roller) : undefined,
      isStuck: upFrom(node).some((one) => styleOf(one).position === "sticky"),
      hidingBoxes,
      edgeBoxes,
      buttonId: button ? ids.get(button) : undefined,
      buttonBox: button ? boxOf(button.getBoundingClientRect()) : undefined,
      keyBoxes: keyBoxesFor(button),
    };
  });

  return {
    lang: document.documentElement.lang,
    windowBox: { left: 0, top: 0, right: innerWidth, bottom: innerHeight },
    windowRollsDown: document.documentElement.scrollHeight > innerHeight + slack,
    texts,
  };
}
