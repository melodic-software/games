import type { Names } from "../../core/wire.ts";
import { bundle } from "../bundle.ts";
import { type Build, secretNames } from "../scripts.ts";

async function buildAll(names: Names, entry: string) {
  const [world, tool] = await Promise.all([
    bundle("world-in-page.ts", { names }),
    bundle(entry, { names }),
  ]);
  return { names, world, tool };
}
export function onceFrom(entry: string): Build {
  let building: ReturnType<typeof buildAll> | undefined;
  return async ({ built }) => {
    building ??= buildAll(secretNames(), entry);
    const { names, world, tool } = await building;
    built(tool);
    return { names, world };
  };
}
export const buildOnce = onceFrom("driven.ts");
