import {
  existsSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { isInside } from "../repository.ts";

/**
 * Gives a clean copy its own node_modules. Without it, Node looks further up, and a shared tool is then
 * the original, with files that the copy lacks. A folder that needs another version of a package than
 * the rest has its own node_modules, which npm put beside its package.json.
 */
export function linkPackages(root: string, copy: string, folders: readonly string[]): void {
  for (const folder of ["", ...folders]) {
    linkFolder({ root: resolve(root), copy: resolve(copy), folder: join(folder, "node_modules") });
  }
}

interface Place {
  readonly root: string;
  readonly copy: string;
  readonly folder: string;
}

function linkFolder({ root, copy, folder }: Place): void {
  const original = join(root, folder);
  if (!existsSync(original)) {
    return;
  }
  mkdirSync(join(copy, folder), { recursive: true });
  for (const entry of readdirSync(original, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory() && (entry.name.startsWith("@") || entry.name === ".bin")) {
      linkFolder({ root, copy, folder: path });
    } else if (entry.isDirectory() || entry.isSymbolicLink()) {
      symlinkSync(targetOf({ root, copy, folder: path }), join(copy, path), "junction");
    }
  }
}

/** A package of this repository leads to its copy, and one from outside to where npm put it. */
function targetOf({ root, copy, folder }: Place): string {
  const path = join(root, folder);
  const target = resolve(path, "..", linkOf(path));
  const inside = relative(root, target);
  const isOurs = isInside(root, target) && !inside.split(sep).includes("node_modules");
  return isOurs ? join(copy, inside) : target;
}

function linkOf(path: string): string {
  try {
    return readlinkSync(path);
  } catch {
    return realpathSync(path);
  }
}
