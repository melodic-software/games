import type { Basket } from "./basket.ts";

interface Given {
  readonly basket: Basket;
  readonly color: string;
}

export const run = ({ basket, color }: Given): Basket => ({
  ...basket,
  berries: basket.berries.filter((berry) => berry.color === color),
});
