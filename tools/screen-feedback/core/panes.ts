import type { Form } from "./docking.ts";

const leastTexts = { high: 34, wide: 64 };

export type Way = "down" | "across";

export function wayOfPanes(
  form: Form,
  { width, height }: { readonly width: number; readonly height: number },
  unit: number,
): Way | undefined {
  if (form === "bottom") {
    return width >= leastTexts.wide * unit ? "across" : undefined;
  }
  return (form === "left" || form === "right") && height >= leastTexts.high * unit
    ? "down"
    : undefined;
}

interface Pull {
  readonly pixels: readonly [number, number];
  readonly sizes: readonly [number, number];
  readonly by: number;
  readonly least: number;
}
export function sizesAfterPull({ pixels, sizes, by, least }: Pull): [number, number] {
  const room = pixels[0] + pixels[1];
  const size = sizes[0] + sizes[1];
  const smallest = Math.min(least, room / 2);
  const first = Math.max(smallest, Math.min(pixels[0] + by, room - smallest));
  const next = Math.round((10 * size * first) / room) / 10;
  return [next, Math.round(10 * (size - next)) / 10];
}
