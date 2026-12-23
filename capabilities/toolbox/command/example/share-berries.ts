import type { Basket } from "./basket.ts";

interface Given {
  readonly basket: Basket;
  readonly people: number;
  /** The file in ./rounding/ that the setting names. */
  readonly rounding: { readonly round: (count: number) => number };
}

export const run = ({ basket, people, rounding }: Given): Basket => ({
  ...basket,
  berries: basket.berries.map(({ color, count }) => ({
    color,
    count: rounding.round(count / people),
  })),
});
