import type { Report } from "../report.ts";
import type { Repository } from "../repository.ts";
import { run } from "../run.ts";

const foundSomething = 1;

/** Off unless asked for: another repository may have no knip settings of its own. */
export function checkDeadCode(
  { root }: Pick<Repository, "root">,
  report: Report,
  {
    enabled = false,
    runProgram = run,
  }: { readonly enabled?: boolean; readonly runProgram?: typeof run } = {},
): void {
  if (!enabled) {
    return;
  }
  const { status, output, errors, isMissing } = runProgram("knip", ["--no-progress"], {
    cwd: root,
  });
  if (isMissing) {
    report.cannotCheck(
      "Every file",
      "Whether a file, an export or a dependency is unused. knip is not on this computer",
    );
  } else if (status === foundSomething) {
    report.refuse(
      "Dead code",
      `is what knip found:\n${output.trim()}`,
      "Delete what nothing uses. If something does use it, name that entry in knip.json",
    );
  } else if (status !== 0) {
    report.refuse(
      "Dead code",
      `could not be looked for, because knip failed: ${errors.trim().split("\n").at(-1)}`,
      "Correct what it names, often knip.json or a package that is not installed",
    );
  }
}
