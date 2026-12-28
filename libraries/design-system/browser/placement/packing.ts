/** What is left of a length for so many parts that stand a gap apart. */
export const withoutGaps = (length: number, parts: number, gap: number): number =>
  length - gap * (parts - 1);

export const equalPart = (length: number, parts: number, gap: number): number =>
  withoutGaps(length, parts, gap) / parts;

export const oneUpTo = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => index + 1);

/** The candidate that is worth the most. Of two that are worth the same, the earlier one. */
export const bestOf = <Candidate>(
  candidates: readonly Candidate[],
  worthOf: (candidate: Candidate) => number,
): Candidate => candidates.reduce((best, one) => (worthOf(one) > worthOf(best) ? one : best));
