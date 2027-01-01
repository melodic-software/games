const step = 1000;
const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

export function sizeInWords(bytes: number): string {
  const power = units.findLastIndex((_, at) => at === 0 || bytes >= step ** at);
  return new Intl.NumberFormat("en", {
    style: "unit",
    unit: units[power],
    unitDisplay: power === 0 ? "long" : "short",
    maximumFractionDigits: power > 1 ? 1 : 0,
  }).format(bytes / step ** power);
}
