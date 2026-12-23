import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Report } from "./report.ts";
import { house, type Repository } from "./repository.ts";
import { run } from "./run.ts";

/** The same settings for every repository, so a private game is not checked less than a public one. */
export function checkTypes({ root, files }: Repository, report: Report): boolean {
  const code = files.filter((path) => /\.[cm]?tsx?$/.test(path));
  if (code.length === 0) {
    return false;
  }
  const scratch = join(root, ".work");
  mkdirSync(scratch, { recursive: true });
  const folder = mkdtempSync(join(scratch, "types-"));
  const settings = {
    extends: join(house, "tsconfig.json"),
    compilerOptions: { typeRoots: [join(house, "node_modules/@types")] },
    include: [],
    files: code.map((path) => join(root, path)),
  };
  writeFileSync(join(folder, "tsconfig.json"), JSON.stringify(settings));
  const compiler = join(house, "node_modules/typescript/bin/tsc");
  const words = [compiler, "--project", folder, "--pretty", "false"];
  const { status, output, errors } = run(process.execPath, words, { cwd: root });
  rmSync(folder, { recursive: true, force: true });
  if (status !== 0) {
    const lines = `${output}${errors}`.split("\n").filter((line) => /^\S/.test(line));
    report.refuse(
      "Types",
      `do not fit in ${lines.length} places:\n    ${lines.slice(0, 10).join("\n    ")}`,
      "Correct them. In a fresh copy, run npm install first",
    );
  }
  return status === 0;
}
