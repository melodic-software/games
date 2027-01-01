import type {
  CoverProbeOutcome,
  OcclusionOutcome,
  OcclusionProbes,
} from "../core/text-fault-probes.ts";

export function probeTextHiders(probes: OcclusionProbes): OcclusionOutcome {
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
  const above = (node: Element): Element | undefined => {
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
  const describe = (node: Element): string =>
    [...upFrom(node)]
      .slice(0, levelsDescribed)
      .map((one) => [one.localName, ...one.classList].join("."))
      .reverse()
      .join(" > ");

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
  const hasGradientToSeeThrough = (node: Element): boolean =>
    styleOf(node)
      .backgroundImage.split(/, (?=[\w-]*(?:gradient|url|image-set)\()/)
      .every((layer) =>
        (layer.match(/\w+\([^()]*\)/g) ?? []).some((color) => alphaOf(color) < leastSolidAlpha),
      );
  const isLookedThrough = (node: Element): boolean => {
    const { width, height } = visualViewport as VisualViewport;
    const rect = node.getBoundingClientRect();
    const across = Math.max(rect.left, width - rect.right);
    const down = Math.max(rect.top, height - rect.bottom);
    const { backgroundColor, opacity, pointerEvents } = styleOf(node);
    return (
      Math.max(across, down) <= slack &&
      (Number(opacity) < leastSolidAlpha ||
        (alphaOf(backgroundColor) < leastSolidAlpha &&
          (node.localName === "canvas" ||
            pointerEvents === "none" ||
            hasGradientToSeeThrough(node))))
    );
  };
  const lookedThrough = new Set(everything.filter(isLookedThrough));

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
  const opensForMoment = (node: Element): boolean =>
    upFrom(node).some((one) => one.matches("dialog, [popover], [role=menu], [role=tooltip]"));

  const everythingFoundAtPoints = new CSSStyleSheet();
  everythingFoundAtPoints.replaceSync("* { pointer-events: auto !important }");
  for (const root of roots) {
    root.adoptedStyleSheets.push(everythingFoundAtPoints);
  }
  try {
    const pastKey = probes.pastKey.map(({ nodeId, points }) => {
      const node = everything[nodeId];
      return points.map(([x, y]) => !node || !hiderAt(node, x, y));
    });
    const cover: CoverProbeOutcome[] = probes.cover.map(
      ({ nodeId, targetId, rollerId, points }) => {
        const node = everything[nodeId];
        const target = everything[targetId];
        const roller = rollerId === undefined ? undefined : everything[rollerId];
        if (!node || !target) {
          return { foreignCount: 0, totalCount: points.length, firstOther: undefined };
        }
        const hiders = points.map(([x, y]) => hiderAt(target, x, y));
        const isHeadOfSameList = (one: Element): boolean =>
          roller !== undefined && isIn(one, roller);
        const foreign = hiders.filter(
          (one): one is Element =>
            one !== undefined &&
            !isHeadOfSameList(one) &&
            (!opensForMoment(one) || opensForMoment(node)),
        );
        return {
          foreignCount: foreign.length,
          totalCount: hiders.length,
          firstOther: foreign[0] ? describe(foreign[0]) : undefined,
        };
      },
    );
    const overlap = probes.overlap.map(({ oneId, otherId, x, y }) => {
      const one = everything[oneId];
      const other = everything[otherId];
      return Boolean(one && other && (hiderAt(one, x, y) || hiderAt(other, x, y)));
    });
    return { pastKey, cover, overlap };
  } finally {
    for (const root of roots) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (one) => one !== everythingFoundAtPoints,
      );
    }
  }
}
