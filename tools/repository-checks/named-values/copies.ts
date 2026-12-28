import type { Kind } from "./facts.ts";
import type { FactPlace } from "./values.ts";

const onlyPrinted: readonly Kind[] = ["constant", "file name", "list"];
const needsConstant: readonly Kind[] = ["address or key", "file name"];

export function copiesIn(facts: FactPlace[]) {
  return [...Map.groupBy(facts, ({ name }) => name)].flatMap(([name, places]) => {
    const first = places[0];
    if (!first || places.length === 1) {
      return [];
    }
    if (needsConstant.includes(first.kind) && !places.some(({ isConstant }) => isConstant)) {
      return [];
    }
    return [{ name, places, refused: !onlyPrinted.includes(first.kind) }];
  });
}

export const locations = (places: readonly FactPlace[]): string =>
  places.map(({ path, line }) => `${path}:${line}`).join(", ");
