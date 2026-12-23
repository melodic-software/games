/** What contract/basket.schema.json describes. In a capability, npm run generate writes this file. */
export interface Basket {
  readonly format: "basket";
  readonly version: 1;
  readonly picture?: string;
  readonly berries: readonly { readonly color: string; readonly count: number }[];
}
