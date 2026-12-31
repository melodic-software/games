export interface Zone {
  readonly id: string;
  readonly share: number;
  readonly isFolded: boolean;
}

export const leastOpenTextSizes = 8;
const headTextSizes = 2.6;
const headPercentWithoutLength = 5;

const sumOf = (numbers: readonly number[]): number =>
  numbers.reduce((sum, number) => sum + number, 0);
const wishesOf = (zones: readonly Zone[]): number =>
  sumOf(zones.map(({ share, isFolded }) => (isFolded ? 0 : share)));

const headPercent = (lengthPixels: number, textPixels: number): number =>
  lengthPixels > 0 ? (headTextSizes * textPixels * 100) / lengthPixels : headPercentWithoutLength;

export function sharesOf(
  zones: readonly Zone[],
  lengthPixels: number,
  textPixels: number,
): number[] {
  const folded = zones.filter(({ isFolded }) => isFolded).length;
  const wantedHead = headPercent(lengthPixels, textPixels);
  const isOneOpen = folded < zones.length;
  const head = isOneOpen ? Math.min(wantedHead, 100 / folded) : wantedHead;
  const rest = Math.max(0, 100 - folded * head);
  const wishes = wishesOf(zones);
  return zones.map(({ share, isFolded }) => (isFolded ? head : (rest * share) / wishes));
}

export function wishedAfter(zones: readonly Zone[], percentages: readonly number[]): number[] {
  const byHand = zones.map((zone, at) => ({ ...zone, share: percentages[at] ?? 0 }));
  const [wishes, whole] = [wishesOf(zones), wishesOf(byHand)];
  return zones.map(({ share, isFolded }, at) => {
    if (isFolded) {
      return share;
    }
    const wished = whole > 0 ? ((byHand[at]?.share ?? 0) * wishes) / whole : share;
    return Math.max(1, Math.round(wished));
  });
}
