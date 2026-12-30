import { randomUUID } from "node:crypto";

import type { Names } from "../core/wire.ts";
import { bundle, keepBundling } from "./bundle.ts";
import { programHasChanged } from "./program.ts";
import { keepVersions } from "./versions.ts";

export interface Scripts {
  readonly names: Names;
  readonly world: string;
  /** The newest version that can be used. */
  tool(): string;
  /** That version has shown itself to the person. */
  works(): void;
  /** That version threw. If it had not shown itself, the one before it comes back. */
  threw(error: string): void;
  /** Why the person does not have what was saved last. */
  problem(): string | undefined;
}

/** Hears of each new version of the tool, until the clean-up ends that. */
export async function makeScripts(
  renewed: () => void,
  cleanUp: AsyncDisposableStack,
): Promise<Scripts> {
  const name = (): string => `f${randomUUID().replaceAll("-", "")}`;
  const names: Names = { ask: name(), hear: name(), world: name() };

  let saved = "";
  let mistake: string | undefined;
  const { saved: take, ...versions } = keepVersions(renewed);

  function built(script: string): void {
    mistake = undefined;
    const isFirst = saved === "";
    // Why: two saves that follow at once can give the same version twice.
    if (script === saved || (!isFirst && programHasChanged())) {
      return;
    }
    saved = script;
    take(script);
  }
  function failed(said: string): void {
    mistake = `What was saved last does not build, so the person has the version before it. ${said}`;
  }
  const [world] = await Promise.all([
    bundle("world-in-page.ts", names),
    keepBundling("open-feedback.ts", names, { built, failed }, cleanUp),
  ]);
  return {
    names,
    world,
    ...versions,
    problem: () => mistake ?? versions.problem(),
  };
}
