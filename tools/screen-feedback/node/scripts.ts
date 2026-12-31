import { randomUUID } from "node:crypto";

import type { Names } from "../core/wire.ts";
import { bundle, keepBundling } from "./bundle.ts";
import { programHasChanged } from "./program.ts";

export interface Scripts {
  readonly names: Names;
  readonly world: string;
  tool(): string;
  works(): void;
  threw(error: string): void;
  problem(): string | undefined;
}

export async function makeScripts(
  renewed: () => void,
  cleanUp: AsyncDisposableStack,
): Promise<Scripts> {
  const name = (): string => `f${randomUUID().replaceAll("-", "")}`;
  const names: Names = { ask: name(), hear: name(), world: name() };

  let saved = "";
  let current = "";
  let working: string | undefined;
  let mistake: string | undefined;
  let crash: string | undefined;

  function built(script: string): void {
    mistake = undefined;
    const isFirst = saved === "";
    if (script === saved || (!isFirst && programHasChanged())) {
      return;
    }
    saved = script;
    crash = undefined;
    current = script;
    if (!isFirst) {
      renewed();
    }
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
