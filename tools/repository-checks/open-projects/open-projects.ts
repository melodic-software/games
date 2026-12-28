import { cpSync, existsSync, rmSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { basename, join } from "node:path";

import { makeGame } from "../create-game/make-game.ts";
import { findProgram, type Needs } from "../engine-program.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  type Home,
  makeScratchFolder,
  matches,
  type Piece,
  type Repository,
  readCapability,
  readJson,
} from "../repository.ts";
import { askGit } from "../run.ts";
import { linkPackages } from "./link-packages.ts";
import { type Command, tryCommand, tryCommandAsync } from "./try-command.ts";

export interface ToolShard {
  readonly index: number;
  readonly total: number;
}

/** What games and experiments may build on, so a change here can break any of them. */
export const foldersInEveryCopy = ["libraries", "tools"];

/** One part of the pieces, by the names of their folders. All parts together are all pieces. */
export const piecesOfShard = <Tested extends Pick<Piece, "folder">>(
  pieces: readonly Tested[],
  { index, total }: ToolShard,
): Tested[] =>
  pieces
    .toSorted((one, other) => one.folder.localeCompare(other.folder))
    .filter((_, place) => place % total === index - 1);

/** Opens every project the way a newcomer would: from a clean copy, with nothing made before. */
export function openProjects(repository: Repository, report: Report, only: string[]): string[] {
  const homes = repository.homes.filter(
    ({ folder, game }) => game && (only.length === 0 || only.includes(folder)),
  );
  return homes.filter((home) => openProject(repository, home, report)).map(({ folder }) => folder);
}

function openProject(repository: Repository, home: Home, report: Report): boolean {
  const { folder, kind, engine, game } = home;
  for (const gap of engine?.notChecked ?? []) {
    report.cannotCheck(folder, gap);
  }
  if (!game?.test) {
    report.cannotCheck(folder, "Whether its rules work. game.json names no test");
  }
  if (!engine || (engine.open.length === 0 && !game?.test)) {
    return false;
  }
  const starterOf = kind === "starter" ? basename(folder) : undefined;
  const target = starterOf ? `games/try-${starterOf}` : folder;
  return inCleanCopy(repository, starterOf ? "libraries" : folder, (copy) => {
    if (starterOf) {
      makeGame(copy, { folder: target, engine: starterOf, mayBeSold: false });
    }
    askGit(copy, "init", "--quiet");
    askGit(copy, "add", "--all");
    return runCommands(home, { copy, target }, report) && engine.open.length > 0;
  });
}

function prepareCleanCopy(repository: Repository, folder: string): string {
  const copy = makeScratchFolder(repository.root, "clean-copy-");
  copyFiles(repository, copy, folder);
  const packages = repository.packages.map((one) => one.folder);
  const copied = packages.filter((path) => existsSync(join(copy, path)));
  linkPackages(repository.root, copy, copied);
  return copy;
}

/** Only files that Git holds or would add, so what lies around on one computer cannot help. */
function inCleanCopy<Result>(
  repository: Repository,
  folder: string,
  work: (copy: string) => Result,
): Result {
  const copy = prepareCleanCopy(repository, folder);
  try {
    return work(copy);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

async function inCleanCopyAsync<Result>(
  repository: Repository,
  folder: string,
  work: (copy: string) => Promise<Result>,
): Promise<Result> {
  const copy = prepareCleanCopy(repository, folder);
  try {
    return await work(copy);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

function copyFiles({ root, files }: Repository, copy: string, folder: string): void {
  const wanted = files.filter(
    (path) =>
      !path.includes("/") ||
      [...foldersInEveryCopy, folder].some((copied) => path.startsWith(`${copied}/`)),
  );
  for (const path of wanted) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
}

function runCommands(
  home: Home,
  { copy, target }: { copy: string; target: string },
  report: Report,
): boolean {
  const cwd = join(copy, target);
  const blockedWhen = home.engine?.blockedWhen ?? [];
  const opening = (home.engine?.open ?? []).map(({ command, mustNotSay = [] }) => ({
    words: command,
    mustNotSay,
    blockedWhen,
  }));
  const mustNotSay = opening.flatMap((command) => command.mustNotSay);
  const test = home.game?.test;
  const commands: Command[] = [
    ...opening,
    ...(test ? [{ words: test, mustNotSay, blockedWhen, isTest: true }] : []),
  ];
  const program = programFor(commands, readJson(cwd, "game.json"));
  if ("missing" in program) {
    report.cannotCheck(
      home.folder,
      `Whether it opens, and whether its test passes. ${program.missing}`,
    );
    return false;
  }
  const place = { owner: home.folder, cwd, ...program, settings: settingsInside(copy) };
  if (!commands.every((command) => tryCommand(command, place, report))) {
    return false;
  }
  return isUnchanged(home, copy, report);
}

const programFor = (commands: Command[], needs: Needs) =>
  commands.some(({ words }) => words.some((word) => word.includes("{program}")))
    ? findProgram(needs)
    : { program: "" };

async function testPiece(
  { repository, copy }: { readonly repository: Repository; readonly copy: string },
  piece: Piece,
  report: Report,
): Promise<boolean> {
  const { folder, capability, host, engine } = piece;
  const { test, notTested, engineVersion } =
    readCapability(repository.root, capability).pieces[host] ?? {};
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
  const program = programFor([command], { engine: host, engineVersion });
  if ("missing" in program) {
    report.cannotCheck(folder, `Whether its tests pass. ${program.missing}`);
    return false;
  }
  const slug = `${capability.replaceAll("/", "-")}-${host}`;
  const place = {
    owner: folder,
    cwd: join(copy, folder),
    settings: settingsInside(copy, slug),
  };
  return tryCommandAsync(command, { ...place, ...program }, report);
}

const mostWorkers = 2;

/** Every piece of a shared tool brings its own test, in whatever language it is written. */
export async function testTools(
  repository: Repository,
  report: Report,
  shard?: ToolShard,
): Promise<string[]> {
  const pieces = shard ? piecesOfShard(repository.pieces, shard) : repository.pieces;
  return inCleanCopyAsync(repository, "libraries", async (copy) => {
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

/** Engines leave settings in a person's own folders. Here they stay inside the copy. */
function settingsInside(copy: string, subdir = ""): Record<string, string> {
  const folder = subdir
    ? join(copy, ".work/engine-settings", subdir)
    : join(copy, ".work/engine-settings");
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

function isUnchanged({ folder }: Home, copy: string, report: Report): boolean {
  const changed = [
    ...askGit(copy, "diff", "--name-only").split("\n"),
    ...askGit(copy, "ls-files", "--others", "--exclude-standard").split("\n"),
  ].filter(Boolean);
  if (changed.length > 0) {
    report.refuse(
      folder,
      `changes when it is opened: ${changed.map((path) => basename(path)).join(", ")}`,
      "Open it once in the engine and commit what it writes, or add that to .gitignore",
    );
  }
  return changed.length === 0;
}
