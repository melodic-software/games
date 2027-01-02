import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { searchForWorkspaceRoot } from "vite";

import type { PictureCaptions } from "../generated/picture-captions.ts";
import { makeFolders } from "./two-folders.ts";

const toolbox = fileURLToPath(import.meta.resolve("@melodic-software/command-runner/toolbox.ts"));
const repository = searchForWorkspaceRoot(import.meta.dirname);
const example: PictureCaptions = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../schemas/examples/picture-captions.example.json"),
    "utf8",
  ),
);

/** The real command, with a page of its own and a history that is gone afterwards. */
export function startReview(
  cleanUp: AsyncDisposableStack,
  { port, changes = example.changes }: { port: number; changes?: PictureCaptions["changes"] },
) {
  const { folder, before, after } = makeFolders(cleanUp);
  const captions = join(folder, "captions.json");
  writeFileSync(captions, JSON.stringify({ ...example, changes }));
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: join(folder, "config"),
    XDG_STATE_HOME: join(folder, "state"),
  };
  const words = ["--before", before, "--after", after, "--captions", captions];
  const program = spawn(
    process.execPath,
    [toolbox, "--root", repository, "review-pictures", ...words, "--port", String(port), "--json"],
    { cwd: folder, env },
  );
  const ended = once(program, "exit");
  cleanUp.defer(async () => {
    program.kill();
    await ended;
  });
  const lines = createInterface({ input: program.stdout })[Symbol.asyncIterator]();
  return {
    program,
    folder,
    env,
    ended,
    nextEvent: async () => JSON.parse((await lines.next()).value ?? "{}"),
  };
}
