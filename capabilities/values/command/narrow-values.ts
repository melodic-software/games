import type { Things } from "./generated/things.ts";
import type { Values } from "./generated/values.ts";

interface Given {
  readonly values: Values;
  readonly things: Things;
  readonly thing: string;
}

export function run({ values, things, thing }: Given): Values {
  const found = things.things[thing];
  if (!found) {
    throw new Error(
      `No thing is called ${thing}. Known: ${Object.keys(things.things).join(", ")}.`,
    );
  }
  const kept = found.values.map((id) => {
    const value = values.values[id];
    if (!value) {
      throw new Error(
        `${thing} is shaped by ${id}, which is not among the values. Correct the id, or add the value.`,
      );
    }
    return [id, value] as const;
  });
  return { ...values, values: Object.fromEntries(kept) };
}
