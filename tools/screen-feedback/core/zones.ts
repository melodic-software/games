import type { Form } from "./docking.ts";

const leastTexts = { high: 34, wide: 64 };

export type Way = "down" | "across";

export function wayOfZones(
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
  readonly sizes: readonly [number, number];
  readonly shares: readonly [number, number];
  readonly by: number;
  readonly least: number;
}
export function sharesAfterPull({ sizes, shares, by, least }: Pull): [number, number] {
  const size = sizes[0] + sizes[1];
  const share = shares[0] + shares[1];
  const smallest = Math.min(least, size / 2);
  const first = Math.max(smallest, Math.min(sizes[0] + by, size - smallest));
  const next = Math.round((10 * share * first) / size) / 10;
  return [next, Math.round(10 * (share - next)) / 10];
}
