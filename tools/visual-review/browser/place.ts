import type { Change, Pair, Scheme } from "../core/review.ts";

export interface Place {
  readonly picture: string;
  readonly scheme?: Scheme | undefined;
}

/** An address for each pair, so that a comment stays with the pictures it was written on. */
export const hashOf = ({ picture, scheme }: Place): string =>
  `#/${[picture, scheme]
    .filter((one) => one !== undefined)
    .map(encodeURIComponent)
    .join("/")}`;

export function placeIn(hash: string): Partial<Place> {
  const [, picture, scheme] = hash.split("/").map(decodeURIComponent);
  return { ...(picture && { picture }), ...(scheme && { scheme: scheme as Scheme }) };
}

/** The pair in the wanted colors, or the nearest to it that there is. */
export const pairIn = ({ pairs }: Change, ...wanted: readonly (Scheme | undefined)[]): Pair =>
  wanted.map((scheme) => pairs.find((one) => one.scheme === scheme)).find(Boolean) ??
  (pairs[0] as Pair);
