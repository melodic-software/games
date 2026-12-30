import { randomUUID } from "node:crypto";

import type { Names } from "../core/wire.ts";
import { bundle, keepBundling } from "./bundle.ts";
import { programHasChanged } from "./program.ts";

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
  const names: Names = {
    ask: name(),
    hear: name(),
    world: name(),
    pageSettings: name(),
  };
  const withNames = (script: string): string =>
    `((NAMES) => {${script}\n})(${JSON.stringify(names)});`;

  let saved = "";
  let current = "";
  let working: string | undefined;
  let mistake: string | undefined;
  let crash: string | undefined;

  function built(script: string): void {
    mistake = undefined;
    const isFirst = saved === "";
    // Why: two saves that follow at once can give the same version twice.
    if (script === saved || (!isFirst && programHasChanged())) {
      return;
    }
    saved = script;
    crash = undefined;
    current = withNames(script);
    if (!isFirst) {
      renewed();
    }
  }
  function failed(said: string): void {
    mistake = `What was saved last does not build, so the person has the version before it. ${said}`;
  }
  const [world] = await Promise.all([
    bundle("world-in-page.ts"),
    keepBundling("open-feedback.ts", { built, failed }, cleanUp),
  ]);
  return {
    names,
    world: withNames(world),
    tool: () => current,
    works() {
      working = current;
    },
    threw(error) {
      if (current === working) {
        return;
      }
      crash = error;
      if (working) {
        current = working;
        // Why: it has to show itself again, and it is not tried twice.
        working = undefined;
        renewed();
      }
    },
    problem() {
      const instead = working ? "has the version before it" : "sees no tool";
      return (
        mistake ??
        (crash && `What was saved last fails when it starts, so the person ${instead}. ${crash}`)
      );
    },
  };
}
