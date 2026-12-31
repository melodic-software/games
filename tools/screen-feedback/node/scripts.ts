import { randomUUID } from "node:crypto";

import type { Names } from "../core/wire.ts";
import { bundle, type Hears, keepBundling } from "./bundle.ts";
import { programHasChanged } from "./program.ts";
import { keepVersions, type Versions } from "./versions.ts";

export interface Scripts extends Omit<Versions, "saved"> {
  readonly names: Names;
  readonly world: string;
}

export type Build = (
  hears: Hears,
  cleanUp: AsyncDisposableStack,
) => Promise<Pick<Scripts, "names" | "world">>;

export function secretNames(): Names {
  const name = (): string => `f${randomUUID().replaceAll("-", "")}`;
  return { ask: name(), hear: name(), world: name() };
}

export const buildAtEachSave: Build = async (hears, cleanUp) => {
  const names = secretNames();
  const [world] = await Promise.all([
    bundle("world-in-page.ts", names),
    keepBundling("open-feedback.ts", names, hears, cleanUp),
  ]);
  return { names, world };
};

export async function makeScripts(
  build: Build,
  renewed: () => void,
  cleanUp: AsyncDisposableStack,
): Promise<Scripts> {
  let saved = "";
  let mistake: string | undefined;
  const { saved: take, ...versions } = keepVersions(renewed);

  function built(script: string): void {
    mistake = undefined;
    const isFirst = saved === "";
    if (script === saved || (!isFirst && programHasChanged())) {
      return;
    }
    saved = script;
    take(script);
  }
  function failed(said: string): void {
    mistake = `What was saved last does not build, so the person has the version before it. ${said}`;
  }
  return {
    ...(await build({ built, failed }, cleanUp)),
    ...versions,
    problem: () => mistake ?? versions.problem(),
  };
}
