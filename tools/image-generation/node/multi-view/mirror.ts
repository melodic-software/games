import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import { MissingHere } from "../generation/provider.ts";
import { runProgram } from "../generation/run-program.ts";

const patienceMs = 60_000;

async function flop(file: string, mirrored: string, workFolder: string): Promise<void> {
  const order = { workFolder, signal: AbortSignal.timeout(patienceMs) };
  const { exitCode, stderr } = await runProgram("magick", [file, "-flop", mirrored], order);
  if (exitCode !== 0) {
    throw new Error(stderr.trim() || "It said nothing.");
  }
}

async function mirrorInto(folder: string, file: string, number: number): Promise<string> {
  const name = `${number}${extname(file)}`;
  const mirrored = `mirrored-${name}`;
  try {
    await copyFile(file, join(folder, name));
    await flop(name, mirrored, folder);
  } catch (error) {
    const why = `${file} could not be mirrored with ImageMagick: ${(error as Error).message}`;
    throw new (error instanceof MissingHere ? MissingHere : Error)(why, { cause: error });
  }
  return join(folder, mirrored);
}

/** Copies with left and right in changed places, one for each file. They are gone when the mirror is closed. */
export async function openMirror() {
  const folder = await mkdtemp(join(tmpdir(), "mirror-"));
  const copies = new Map<string, Promise<string>>();
  return {
    copyOf(file: string): Promise<string> {
      const copy = copies.get(file) ?? mirrorInto(folder, file, copies.size + 1);
      copies.set(file, copy);
      return copy;
    },
    [Symbol.asyncDispose]: () => rm(folder, { recursive: true, force: true }),
  };
}
