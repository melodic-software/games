import { mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Two captures that share a folder would otherwise both report success, and one would show the other's page. */
export function writePicture(file: string, image: Buffer, startedAt: number): void {
  const existing = statSync(file, { throwIfNoEntry: false });
  if (existing && existing.mtimeMs > startedAt) {
    throw new Error(
      `Another capture saved ${file} during this one. Give each capture its own --folder.`,
    );
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.${process.pid}`, image);
  renameSync(`${file}.${process.pid}`, file);
}
