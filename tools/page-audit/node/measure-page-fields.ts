import type { MeasuredField, MeasuredSpoken } from "../core/text-fault-rules.ts";

export interface MeasuredPageFields {
  readonly fields: readonly MeasuredField[];
  readonly spoken: readonly MeasuredSpoken[];
}

export function measurePageFields(testLanguage: string): MeasuredPageFields {
  const levelsDescribed = 3;
  const spokenAttributes = ["aria-label", "aria-valuetext", "title", "placeholder", "alt"];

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
  const isToBeTranslated = (node: Element): boolean =>
    !upFrom(node).some((one) => one.getAttribute("translate") === "no");

  function collectFields(): MeasuredField[] {
    const fields: MeasuredField[] = [];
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
      fields.push({
        where: describe(field),
        text: words,
        measuredWidth: pen.measureText(words).width,
        clientWidth: field.clientWidth,
        paddingLeft: Number.parseFloat(paddingLeft),
        paddingRight: Number.parseFloat(paddingRight),
      });
    }
    return fields;
  }

  function collectSpoken(): MeasuredSpoken[] {
    if (document.documentElement.lang !== testLanguage) {
      return [];
    }
    const spoken: MeasuredSpoken[] = [];
    for (const node of everything.filter((one) => isSeen(one) && isToBeTranslated(one))) {
      for (const attribute of spokenAttributes) {
        const text = node.getAttribute(attribute) ?? "";
        if (text) {
          spoken.push({ where: describe(node), attribute, text });
        }
      }
    }
    return spoken;
  }

  return { fields: collectFields(), spoken: collectSpoken() };
}
