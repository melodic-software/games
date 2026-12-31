import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Report } from "./report.ts";
import { house, type Repository } from "./repository.ts";
import { run } from "./run.ts";

const mostLinesTold = 10;

export function checkTypes({ root, files }: Repository, report: Report): boolean {
  const config = join(root, "tsconfig.json");
  if (!existsSync(config) || !files.some((path) => /\.[cm]?tsx?$/.test(path))) {
    return false;
  }
  const compiler = join(house, "node_modules/typescript/bin/tsc");
  const words = [compiler, "--noEmit", "--project", config, "--pretty", "false"];
  const { status, output, errors } = run(process.execPath, words, { cwd: root });
  if (status !== 0) {
    const lines = `${output}${errors}`.split("\n").filter((line) => /^\S/.test(line));
    report.refuse(
      "Types",
      `do not fit in ${lines.length} places:\n    ${lines.slice(0, mostLinesTold).join("\n    ")}`,
      "Correct them. In a fresh copy, run the first three commands of README.md first",
    );
  }
  return status === 0;
}
