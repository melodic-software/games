export interface Repeat {
  readonly id: string;
  readonly index: number;
}

export const repeatsIn = (ids: readonly string[]): Repeat[] =>
  ids.flatMap((id, index) => (ids.indexOf(id) < index ? [{ id, index }] : []));
