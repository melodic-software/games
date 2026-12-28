import type { SceneObjects } from "./generated/scene-objects.ts";
import type { Values } from "./generated/values.ts";

interface Given {
  readonly values: Values;
  readonly things: SceneObjects;
  readonly thing: string;
}

/** Every object in JavaScript also answers to names like "constructor", which nobody wrote. */
const ownEntry = <Entry>(all: Record<string, Entry>, id: string): Entry | undefined =>
  Object.hasOwn(all, id) ? all[id] : undefined;

export function run({ values, things, thing }: Given): Values {
  const found = ownEntry(things.things, thing);
  if (!found) {
    throw new Error(
      `No thing is called ${thing}. Known: ${Object.keys(things.things).join(", ")}.`,
    );
  }
  const kept = found.values.map((id) => {
    const value = ownEntry(values.values, id);
    if (!value) {
      throw new Error(
        `${thing} is shaped by ${id}, which is not among the values. Correct the id, or add the value.`,
      );
    }
    return [id, value] as const;
  });
  return { ...values, values: Object.fromEntries(kept) };
}
