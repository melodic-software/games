import { cpSync, existsSync, rmSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { join } from "node:path";

import type { Report } from "../report.ts";
import {
  filesIn,
  makeScratchFolder,
  matches,
  type Piece,
  type Repository,
  readCapability,
} from "../repository.ts";
import { linkPackages } from "./link-packages.ts";
import { tryCommand } from "./try-command.ts";

export interface ToolShard {
  readonly index: number;
  readonly total: number;
}

/** What a clean copy holds, so a change here can break the tests of any part. */
export const foldersInEveryCopy = ["libraries", "tools"];

/** One part of the pieces, by the names of their folders. All parts together are all pieces. */
export const piecesOfShard = <Tested extends Pick<Piece, "folder">>(
  pieces: readonly Tested[],
  { index, total }: ToolShard,
): Tested[] =>
  pieces
    .toSorted((one, other) => one.folder.localeCompare(other.folder))
    .filter((_, place) => place % total === index - 1);

function prepareCleanCopy(repository: Repository): string {
  const copy = makeScratchFolder(repository.root, "clean-copy-");
  copyFiles(repository, copy);
  const packages = repository.packages.map((one) => one.folder);
  const copied = packages.filter((path) => existsSync(join(copy, path)));
  linkPackages(repository.root, copy, copied);
  return copy;
}

/** Only files that Git holds or would add, so what lies around on one computer cannot help. */
async function inCleanCopy<Result>(
  repository: Repository,
  work: (copy: string) => Promise<Result>,
): Promise<Result> {
  const copy = prepareCleanCopy(repository);
  try {
    return await work(copy);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

function copyFiles({ root, files }: Repository, copy: string): void {
  const wanted = files.filter(
    (path) =>
      !path.includes("/") || foldersInEveryCopy.some((copied) => path.startsWith(`${copied}/`)),
  );
  for (const path of wanted) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
}

async function testPiece(
  { repository, copy }: { readonly repository: Repository; readonly copy: string },
  piece: Piece,
  report: Report,
): Promise<boolean> {
  const { folder, capability, host, engine } = piece;
  const { test, notTested } = readCapability(repository.root, capability).pieces[host] ?? {};
  if (!test) {
    refuseIdleTests(repository, piece, report);
    const reason = notTested ?? "Its module.json does not say how to test it";
    report.cannotCheck(folder, `Whether it works. ${reason}`);
    return false;
  }
  if (notTested) {
    report.cannotCheck(folder, `A part that no automatic test covers. ${notTested}`);
  }
  const blockedWhen = engine?.blockedWhen ?? [];
  const command = { words: test, blockedWhen, isTest: true };
  const slug = `${capability.replaceAll("/", "-")}-${host}`;
  const place = {
    owner: folder,
    cwd: join(copy, folder),
    settings: settingsInside(copy, slug),
  };
  return tryCommand(command, place, report);
}

const mostWorkers = 2;

/** Every piece of a shared tool brings its own test, in whatever language it is written. */
export async function testTools(
  repository: Repository,
  report: Report,
  shard?: ToolShard,
): Promise<string[]> {
  const pieces = shard ? piecesOfShard(repository.pieces, shard) : repository.pieces;
  return inCleanCopy(repository, async (copy) => {
    const passed = new Array<boolean>(pieces.length).fill(false);
    const workers = shard
      ? 1
      : Math.max(1, Math.min(mostWorkers, pieces.length, availableParallelism()));
    let next = 0;

    async function runWorker(): Promise<void> {
      while (next < pieces.length) {
        const index = next;
        next += 1;
        const piece = pieces[index];
        if (piece) {
          passed[index] = await testPiece({ repository, copy }, piece, report);
        }
      }
    }

    await Promise.all(Array.from({ length: workers }, () => runWorker()));
    return pieces.filter((_, index) => passed[index]).map(({ folder }) => folder);
  });
}

function refuseIdleTests(
  repository: Repository,
  { folder, capability, host }: Piece,
  report: Report,
): void {
  const tests = filesIn(repository, folder).filter((path) =>
    matches(path, ["{libraries,tools}/**/*.test.{cjs,mjs,js,cts,mts,ts}"]),
  );
  if (tests.length > 0) {
    report.refuse(
      folder,
      `has tests that nothing runs: ${tests.map((path) => path.slice(folder.length + 1)).join(", ")}`,
      `In ${capability}/module.json, add the command that runs them as "test" under "${host}". Do not delete or rename them, and "notTested" is not enough`,
    );
  }
}

/** Programs leave settings in a person's own folders. Here they stay inside the copy. */
function settingsInside(copy: string, owner: string): Record<string, string> {
  const folder = join(copy, ".work/settings", owner);
  const names = ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "APPDATA", "LOCALAPPDATA"];
  return {
    ...Object.fromEntries(names.map((name) => [name, folder])),
    PLAYWRIGHT_BROWSERS_PATH: browsersFolder(),
  };
}

/** Browsers are not settings, but Playwright looks for them in the same places: https://playwright.dev/docs/browsers */
function browsersFolder(): string {
  const { PLAYWRIGHT_BROWSERS_PATH, XDG_CACHE_HOME, LOCALAPPDATA } = process.env;
  const caches: Partial<Record<NodeJS.Platform, string>> = {
    darwin: join(homedir(), "Library/Caches"),
    win32: LOCALAPPDATA || join(homedir(), "AppData/Local"),
  };
  const cache = caches[process.platform] ?? (XDG_CACHE_HOME || join(homedir(), ".cache"));
  return PLAYWRIGHT_BROWSERS_PATH || join(cache, "ms-playwright");
}
