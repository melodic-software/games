import type { Picture } from "./ink.ts";

export type Color = readonly [red: number, green: number, blue: number];

export const colorAt = ({ width, data }: Picture, x: number, y: number): Color => {
  const at = 4 * (y * width + x);
  return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
};

/** The largest difference in one of the three channels. */
export const apart = (one: Color, other: Color): number =>
  Math.max(...one.map((part, at) => Math.abs(part - (other[at] ?? 0))));

const lightnessOf = (color: Color): number => {
  const [red = 0, green = 0, blue = 0] = color
    .map((part) => part / 255)
    .map((part) => (part <= 0.040_45 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
export const contrast = (one: Color, other: Color): number => {
  const [dark = 0, light = 0] = [lightnessOf(one), lightnessOf(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
};
