import { cpSync, existsSync, rmSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { join } from "node:path";

import type { Report } from "../report.ts";
import {
  filesIn,
  makeScratchFolder,
  matches,
  type Repository,
  readModuleManifest,
  type Target,
} from "../repository.ts";
import { isBelowParentFolder } from "../settings.ts";
import { linkPackages } from "./link-packages.ts";
import { keepTimes, longestFirst, readTimes } from "./measured-times.ts";
import { tryCommand } from "./try-command.ts";

export interface ToolShard {
  readonly index: number;
  readonly total: number;
}

export const targetsOfShard = <Tested extends Pick<Target, "folder">>(
  targets: readonly Tested[],
  { index, total }: ToolShard,
): Tested[] =>
  targets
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

function copyFiles({ root, files, settings }: Repository, copy: string): void {
  const wanted = files.filter((path) => !path.includes("/") || isBelowParentFolder(settings, path));
  for (const path of wanted) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
}

const testFilesIn = (repository: Repository, folder: string): string[] =>
  filesIn(repository, folder).filter((path) =>
    matches(path, ["**/*.test.{cjs,mjs,js,cts,mts,ts}"]),
  );

function isDivisible(
  repository: Repository,
  { folder, module, host }: Target,
  { total }: ToolShard,
): boolean {
  const [program, flag] = readModuleManifest(repository.root, module).targets[host]?.test ?? [];
  const isNodeTest = program === "node" && flag === "--test";
  const hasFileForEachShard = testFilesIn(repository, folder).length >= total;
  return isNodeTest && hasFileForEachShard;
}

interface TestRun {
  readonly target: Target;
  readonly share?: ToolShard;
}

function runsOfShard(repository: Repository, shard: ToolShard): TestRun[] {
  const large = repository.targets.filter((target) => isDivisible(repository, target, shard));
  const small = repository.targets.filter((target) => !large.includes(target));
  return [
    ...large.map((target) => ({ target, share: shard })),
    ...targetsOfShard(small, shard).map((target) => ({ target })),
  ];
}

const commandOf = (test: string[], share?: ToolShard): string[] =>
  share ? test.toSpliced(2, 0, `--test-shard=${share.index}/${share.total}`) : test;

async function testTarget(
  { repository, copy }: { readonly repository: Repository; readonly copy: string },
  { target, share }: TestRun,
  report: Report,
): Promise<boolean> {
  const { folder, module, host } = target;
  const { test, notTested } = readModuleManifest(repository.root, module).targets[host] ?? {};
  if (!test) {
    refuseIdleTests(repository, target, report);
    const reason = notTested ?? "Its module.json does not say how to test it";
    report.cannotCheck(folder, `Whether it works. ${reason}`);
    return false;
  }
  if (notTested) {
    report.cannotCheck(folder, `What no automatic test covers. ${notTested}`);
  }
  const slug = `${module.replaceAll("/", "-")}-${host}`;
  const place = { owner: folder, cwd: join(copy, folder), settings: settingsInside(copy, slug) };
  return tryCommand({ words: commandOf(test, share), isTest: true }, place, report);
}

export const mostWorkers = 2;

/** Every target of a shared tool brings its own test, in whatever language it is written. */
export async function testTools(
  repository: Repository,
  report: Report,
  shard?: ToolShard,
): Promise<string[]> {
  const runs: TestRun[] = shard
    ? runsOfShard(repository, shard)
    : longestFirst(repository.targets, readTimes(repository.root)).map((target) => ({ target }));
  return inCleanCopy(repository, async (copy) => {
    const queue = [...runs];
    const times: Record<string, number> = {};
    const workers = shard
      ? 1
      : Math.max(1, Math.min(mostWorkers, runs.length, availableParallelism()));

    async function runWorker(): Promise<void> {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const started = performance.now();
        if (await testTarget({ repository, copy }, next, report)) {
          times[next.target.folder] = Math.round(performance.now() - started);
        }
      }
    }

    await Promise.all(Array.from({ length: workers }, () => runWorker()));
    if (!shard) {
      keepTimes(repository.root, times);
    }
    return repository.targets.map(({ folder }) => folder).filter((folder) => folder in times);
  });
}

function refuseIdleTests(
  repository: Repository,
  { folder, module, host }: Target,
  report: Report,
): void {
  const tests = testFilesIn(repository, folder);
  if (tests.length > 0) {
    report.refuse(
      folder,
      `has tests that nothing runs: ${tests.map((path) => path.slice(folder.length + 1)).join(", ")}`,
      `In ${module}/module.json, add the command that runs them as "test" under "${host}". Do not delete or rename them, and "notTested" is not enough`,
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
