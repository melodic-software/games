import type { Names } from "../../core/wire.ts";
import { bundle } from "../bundle.ts";
import { type Build, secretNames } from "../scripts.ts";

async function buildAll(names: Names) {
  const [world, tool] = await Promise.all([
    bundle("world-in-page.ts", { names }),
    bundle("driven.ts", { names }),
  ]);
  return { names, world, tool };
}
let building: ReturnType<typeof buildAll> | undefined;

export const buildOnce: Build = async ({ built }) => {
  building ??= buildAll(secretNames());
  const { names, world, tool } = await building;
  built(tool);
  return { names, world };
};
