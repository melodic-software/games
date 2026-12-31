import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Report } from "../report.ts";
import type { Repository } from "../repository.ts";
import { runAsync } from "../run.ts";

const foundSomething = 1;
const knipMissing = "Whether a file, an export or a dependency is unused. Run: npm install";

/** Off unless asked for: another repository may have no knip settings of its own. */
export async function checkDeadCode(
  { root }: Pick<Repository, "root">,
  report: Report,
  {
    enabled = false,
    runProgram = runAsync,
    hasBinary = existsSync,
  }: {
    readonly enabled?: boolean;
    readonly runProgram?: typeof runAsync;
    readonly hasBinary?: (path: string) => boolean;
  } = {},
): Promise<void> {
  if (!enabled) {
    return;
  }
  const knipEntry = join(root, "node_modules", "knip", "bin", "knip.js");
  if (!hasBinary(knipEntry)) {
    report.cannotCheck("Every file", knipMissing);
    return;
  }
  const { status, output, errors, isMissing } = await runProgram(
    process.execPath,
    // Why: the cache of knip 6.58 keeps its answer when a built file appears or disappears.
    [knipEntry, "--no-progress"],
    { cwd: root },
  );
  if (isMissing) {
    report.cannotCheck("Every file", knipMissing);
  } else if (status === foundSomething) {
    report.refuse(
      "Dead code",
      `is what knip found:\n${output.trim()}`,
      "Delete what nothing uses. If something does use it, name that entry in knip.json. If it names files that a build makes, build first",
    );
  } else if (status !== 0) {
    report.refuse(
      "Dead code",
      `could not be looked for, because knip failed: ${errors.trim().split("\n").at(-1)}`,
      "Correct what it names, often knip.json or a package that is not installed",
    );
  }
}
