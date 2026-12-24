export interface SetToAsk {
  readonly pictures: number;
  /** Whether it was still to be answered when the page opened. */
  readonly wasOpen: boolean;
}

const setsToLearn = 3;

/**
 * Whether the page still explains the keys at a set: at the first three, and once more at the first
 * three with one picture, because there 1 means yes and X means no.
 */
export function explainsKeys(set: number, sets: readonly SetToAsk[]): boolean {
  const isAlone = sets[set]?.pictures === 1;
  const before = sets
    .slice(0, set)
    .filter(({ pictures, wasOpen }) => wasOpen && (pictures === 1) === isAlone);
  return before.length < setsToLearn;
}
