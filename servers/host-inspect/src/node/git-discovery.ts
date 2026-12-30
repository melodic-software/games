import type { Dirent } from "node:fs";
import { lstat, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { ACCESS_DENIED_PATTERN, REPO_FILTER_HOOK_PATTERN } from "../core/git-policy-constants.ts";
import type { RepoLocation } from "../core/porcelain.ts";
import { extractOriginSlugFromGitConfigList } from "../core/repo-slug.ts";
import { type ExecPort, execFailed, formatExecError } from "./exec.ts";

export const MAX_SCAN_DEPTH = 4;
export const LOCAL_GIT_CONCURRENCY = 8;

export const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "bin",
  "obj",
  "target",
  ".work",
  ".venv",
  "__pycache__",
]);

export const BARE_INDEX_ARGS = [
  "rev-parse",
  "--path-format=absolute",
  "--is-bare-repository",
  "--git-path",
  "index",
] as const;

export const BARE_SCOPE_ARGS = ["config", "--show-scope", "--get", "core.bare"] as const;

export interface DiscoveryState {
  readonly seen: Set<string>;
  readonly out: RepoLocation[];
  readonly limit: number;
}

async function resolveIsWorktree(dir: string, gitEntry: Dirent): Promise<boolean> {
  if (gitEntry.isFile()) {
    return true;
  }
  if (gitEntry.isDirectory()) {
    return false;
  }
  try {
    return (await lstat(join(dir, ".git"))).isFile();
  } catch {
    return false;
  }
}

export async function discoverLocalGitDirs(
  dir: string,
  depth: number,
  state: DiscoveryState,
): Promise<boolean> {
  if (state.out.length >= state.limit || depth > MAX_SCAN_DEPTH) {
    return true;
  }
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }

  const gitEntry = entries.find((entry) => entry.name === ".git");
  if (gitEntry !== undefined) {
    if (!state.seen.has(dir)) {
      state.seen.add(dir);
      state.out.push({ path: dir, isWorktree: await resolveIsWorktree(dir, gitEntry) });
    }
    return true;
  }

  for (const entry of entries) {
    if (state.out.length >= state.limit) {
      return true;
    }
    if (!entry.isDirectory() || entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) {
      continue;
    }
    await discoverLocalGitDirs(join(dir, entry.name), depth + 1, state);
  }
  return true;
}

export type LocalRepoConfigCheck =
  | { readonly kind: "ok"; readonly repoSlug?: string | undefined }
  | { readonly kind: "filter"; readonly repoSlug?: string | undefined }
  | { readonly kind: "access-denied"; readonly detail: string }
  | { readonly kind: "error"; readonly detail: string };

export async function checkLocalRepoConfig(
  repoPath: string,
  exec: ExecPort,
  timeoutMs: number,
): Promise<LocalRepoConfigCheck> {
  const cfg = await exec.execFile(
    "git",
    ["--no-optional-locks", "-C", repoPath, "config", "--show-scope", "--list", "--includes"],
    { timeoutMs, env: { GIT_NO_LAZY_FETCH: "1" } },
  );
  if (execFailed(cfg)) {
    const detail = formatExecError(cfg);
    if (ACCESS_DENIED_PATTERN.test(cfg.stderr)) {
      return { kind: "access-denied", detail };
    }
    return { kind: "error", detail };
  }
  const repoSlug = extractOriginSlugFromGitConfigList(cfg.stdout);
  if (REPO_FILTER_HOOK_PATTERN.test(cfg.stdout)) {
    return repoSlug === undefined ? { kind: "filter" } : { kind: "filter", repoSlug };
  }
  return repoSlug === undefined ? { kind: "ok" } : { kind: "ok", repoSlug };
}

function countGoneBranchesFromOutput(stdout: string): number {
  let count = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (line === "\t[gone]") {
      count += 1;
    }
  }
  return count;
}

export interface LocalGoneProbeOverrides {
  readonly safeDir?: string | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
}

export async function probeLocalGoneBranches(
  repoPath: string,
  exec: ExecPort,
  timeoutMs: number,
  overrides?: LocalGoneProbeOverrides,
): Promise<
  | { readonly ok: true; readonly count: number }
  | { readonly ok: false; readonly accessDenied: boolean; readonly detail: string }
> {
  const safeArgs =
    overrides?.safeDir === undefined ? [] : ["-c", `safe.directory=${overrides.safeDir}`];
  const repoArgs = overrides?.env?.GIT_DIR === undefined ? ["-C", repoPath] : [];
  const res = await exec.execFile(
    "git",
    [
      ...safeArgs,
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      ...repoArgs,
      "for-each-ref",
      "--format=%(worktreepath)%09%(upstream:track)",
      "refs/heads",
    ],
    { timeoutMs, env: { GIT_NO_LAZY_FETCH: "1", LC_ALL: "C", ...(overrides?.env ?? {}) } },
  );
  if (execFailed(res)) {
    return {
      ok: false,
      accessDenied: ACCESS_DENIED_PATTERN.test(res.stderr),
      detail: formatExecError(res),
    };
  }
  return { ok: true, count: countGoneBranchesFromOutput(res.stdout) };
}

export async function localBareCheckoutScope(
  item: RepoLocation,
  exec: ExecPort,
  timeoutMs: number,
  privateGit?: { readonly env: Readonly<Record<string, string>>; readonly safeDir: string },
): Promise<string | undefined> {
  const prefix =
    privateGit === undefined
      ? ["--no-optional-locks", "-C", item.path]
      : ["-c", `safe.directory=${privateGit.safeDir}`, "--no-optional-locks"];
  const options = { timeoutMs, env: privateGit?.env ?? { GIT_NO_LAZY_FETCH: "1" } };
  const bare = await exec.execFile("git", [...prefix, ...BARE_INDEX_ARGS], options);
  if (execFailed(bare)) {
    return undefined;
  }
  const [flag, index] = bare.stdout.split(/\r?\n/);
  if (flag !== "true" || !index) {
    return undefined;
  }
  const indexFile = await stat(index).catch(() => undefined);
  if (!indexFile?.isFile()) {
    return undefined;
  }
  const config = await exec.execFile("git", [...prefix, ...BARE_SCOPE_ARGS], options);
  return execFailed(config) ? undefined : /^(local|worktree)\t/.exec(config.stdout)?.[1];
}
