export function faultsIn(root: ShadowRoot): string[] {
  const pen = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  type Color = readonly [number, number, number, number];
  function read(color: string): Color {
    if (!pen) {
      throw new Error("There is no canvas.");
    }
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, alpha = 0] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, alpha / 255];
  }
  const over = ([r, g, b, alpha]: Color, [r2, g2, b2]: Color): Color => [
    r * alpha + r2 * (1 - alpha),
    g * alpha + g2 * (1 - alpha),
    b * alpha + b2 * (1 - alpha),
    1,
  ];
  function lightnessOf([r, g, b]: Color): number {
    const [x = 0, y = 0, z = 0] = [r, g, b]
      .map((channel) => channel / 255)
      .map((channel) =>
        channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
      );
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  }
  function contrast(one: Color, other: Color): number {
    const [dark = 0, light = 0] = [lightnessOf(one), lightnessOf(other)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  }
  function groundOf(element: Element | null): Color {
    if (!element) {
      return [255, 255, 255, 1];
    }
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    const picture = backgroundImage.match(/(?:rgba?|oklch|oklab|color)\([^()]*\)/)?.[0];
    const color = read(picture ?? backgroundColor);
    return color[3] === 1 ? color : over(color, groundOf(element.parentElement));
  }

  const isSeen = (element: Element): boolean =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const nameOf = (element: Element): string =>
    `${element.localName} "${element.textContent.trim().slice(0, 20)}"`;
  function wordsBox(element: Element): DOMRect {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  }
  function partInView(element: Element, box: DOMRect): DOMRect {
    let { left, top, right, bottom } = box;
    for (let at = element.parentElement; at; at = at.parentElement) {
      if (getComputedStyle(at).overflowY !== "visible") {
        const around = at.getBoundingClientRect();
        [left, top] = [Math.max(left, around.left), Math.max(top, around.top)];
        [right, bottom] = [Math.min(right, around.right), Math.min(bottom, around.bottom)];
      }
    }
    return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
  }
  const isApart = (one: DOMRect, other: DOMRect, most: number): boolean =>
    Math.min(one.right, other.right) - Math.max(one.left, other.left) <= most ||
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) <= most;

  const isInFoot = (element: Element): boolean => element.closest(".settings-foot") !== null;

  function faultsOf(element: HTMLElement, panel: Element): string[] {
    const style = getComputedStyle(element);
    const ground = groundOf(element);
    const isShortened = style.textOverflow === "ellipsis";
    const words = wordsBox(element);
    const wordsInView = partInView(element, words);
    const around = (element.closest("button") ?? panel).getBoundingClientRect();
    const covering = [...panel.querySelectorAll("button")].find(
      (key) =>
        isSeen(key) &&
        isInFoot(key) === isInFoot(element) &&
        !key.contains(element) &&
        !isApart(wordsInView, partInView(key, key.getBoundingClientRect()), 3),
    );
    return [
      ...(contrast(over(read(style.color), ground), ground) < 4.5 ? ["cannot be read"] : []),
      ...(!isShortened && (words.left < around.left - 1 || words.right > around.right + 1)
        ? ["is cut"]
        : []),
      ...(!isShortened && covering ? [`lies under ${nameOf(covering)}`] : []),
    ].map((fault) => `${nameOf(element)} ${fault}`);
  }

  const panels = [...root.querySelectorAll(".desk, .own-window")].filter(isSeen);
  const boxes = panels.map((panel) => panel.getBoundingClientRect());
  const [first, second] = boxes;
  const pins = [...root.querySelectorAll(".pin")].filter(isSeen);
  return [
    ...pins.flatMap((pin) => {
      const { left, top, right, bottom } = pin.getBoundingClientRect();
      const isCut = Math.min(left, top, innerWidth - right, innerHeight - bottom) < 0;
      const isOwn = panels[1]?.querySelector(".number")?.textContent === pin.textContent;
      const isUnder = isOwn && second && !isApart(pin.getBoundingClientRect(), second, 0);
      const isCrossed = [...root.querySelectorAll(".mark")].some(
        (line) => pin.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return [
        ...(isCut ? [`Number ${pin.textContent} is cut`] : []),
        ...(isUnder ? [`Number ${pin.textContent} lies under the editor`] : []),
        ...(isCrossed ? [`Number ${pin.textContent} lies under a line`] : []),
      ];
    }),
    ...boxes
      .filter(({ left, top, right, bottom }) =>
        [left, top, innerWidth - right, innerHeight - bottom].some((room) => room < -0.5),
      )
      .map(() => "A panel leaves the window"),
    ...(first && second && !isApart(first, second, 1) ? ["The editor covers the panel"] : []),
    ...panels.flatMap((panel) =>
      [...panel.querySelectorAll("button")]
        .filter(isSeen)
        .filter((key) => {
          const [own, around] = [key.getBoundingClientRect(), panel.getBoundingClientRect()];
          return own.left < around.left || own.right > around.right;
        })
        .map((key) => `${key.ariaLabel ?? nameOf(key)} leaves its panel`),
    ),
    ...panels.flatMap((panel) =>
      [...panel.querySelectorAll<HTMLElement>("*")]
        .filter((one) => isSeen(one) && !one.closest(".unseen, svg, .lever"))
        .filter(({ childNodes }) =>
          [...childNodes].some((node) => node instanceof Text && node.data.trim() !== ""),
        )
        .flatMap((element) => faultsOf(element, panel)),
    ),
  ];
}
