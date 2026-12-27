import { type Lens, plainLens } from "@melodic-software/image-comparison";

const lanternLens: Lens = { ...plainLens, id: "lantern", words: "By lantern light", help: "" };

export const lensesFor = (kind: string, usual: readonly Lens[]): readonly Lens[] =>
  kind === "place" ? [lanternLens, ...usual] : usual;
