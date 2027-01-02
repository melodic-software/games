import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";

import { searchForWorkspaceRoot } from "vite";

export const repository = searchForWorkspaceRoot(import.meta.dirname);
const own = "@melodic-software";

/** A working copy of its own, with the packages from outside that this one has. */
export function copyWorkingCopy(cleanUp: AsyncDisposableStack): string {
  const copy = mkdtempSync(join(tmpdir(), "working-copy-"));
  cleanUp.defer(() => rmSync(copy, { recursive: true, force: true }));
  const packages = join(repository, "node_modules");
  const isCopied = (path: string): boolean => ![".git", ".vite"].includes(basename(path));
  const parts = ["libraries", "tools", "packages", "package.json"];
  for (const part of parts.filter((one) => existsSync(join(repository, one)))) {
    cpSync(join(repository, part), join(copy, part), {
      recursive: true,
      filter: isCopied,
      verbatimSymlinks: true,
    });
  }
  mkdirSync(join(copy, "node_modules", own), { recursive: true });
  for (const name of readdirSync(packages).filter((one) => one !== own)) {
    symlinkSync(join(packages, name), join(copy, "node_modules", name));
  }
  const ours = readdirSync(join(packages, own));
  for (const name of ours.filter((one) => existsSync(join(packages, own, one)))) {
    const home = relative(repository, realpathSync(join(packages, own, name)));
    symlinkSync(join(copy, home), join(copy, "node_modules", own, name));
  }
  return copy;
}
