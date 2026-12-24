import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Replaces a file whole or not at all, so a crash never leaves half of one. */
export function writeWhole(path: string, document: object): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.part`, `${JSON.stringify(document, null, 2)}\n`);
  renameSync(`${path}.part`, path);
}
