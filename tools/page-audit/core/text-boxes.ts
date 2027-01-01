export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface Line extends Box {
  readonly words: number;
}

export interface WordBox {
  readonly word: string;
  readonly boxes: readonly Box[];
}

export const slack = 1;
const wholeInPercent = 100;
const leastSolidAlpha = 0.5;
export const sharesAcross = [0.04, 0.27, 0.5, 0.73, 0.96] as const;
export const sharesDown = [0.1, 0.5, 0.9] as const;

export const shared = (one: Box, other: Box): Box => ({
  left: Math.max(one.left, other.left),
  right: Math.min(one.right, other.right),
  top: Math.max(one.top, other.top),
  bottom: Math.min(one.bottom, other.bottom),
});

export const least = ({ left, right, top, bottom }: Box): number =>
  Math.min(right - left, bottom - top);

export const middleOf = ({ left, right, top, bottom }: Box): readonly [number, number] => [
  (left + right) / 2,
  (top + bottom) / 2,
];

export const outOf = (
  inner: Box,
  outer: Box,
): { readonly across: number; readonly down: number } => ({
  across: Math.max(outer.left - inner.left, inner.right - outer.right),
  down: Math.max(outer.top - inner.top, inner.bottom - outer.bottom),
});

export const clipToBounds = (box: Box, bounds: readonly Box[]): Box =>
  bounds.reduce((seen, bound) => shared(seen, bound), box);

export function linesOf(boxes: readonly Box[]): Line[] {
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

export const alphaOf = (color: string): number => {
  const [, alpha] = /(?:\/|,[^,]+,[^,]+,)\s*([\d.]+%?)\)$/.exec(color) ?? [];
  return alpha === undefined
    ? 1
    : Number.parseFloat(alpha) / (alpha.endsWith("%") ? wholeInPercent : 1);
};

export const hasGradientToSeeThrough = (backgroundImage: string): boolean =>
  backgroundImage
    .split(/, (?=[\w-]*(?:gradient|url|image-set)\()/)
    .every((layer) =>
      (layer.match(/\w+\([^()]*\)/g) ?? []).some((color) => alphaOf(color) < leastSolidAlpha),
    );
