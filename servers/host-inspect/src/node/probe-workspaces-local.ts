import type { TargetConfig } from "../core/config-types.ts";
import {
  bareCheckoutError,
  FILTER_SKIP_REASON,
  GIT_FATAL_EXIT,
  UNSAFE_CROSS_USER_CONFIG_REASON,
} from "../core/git-policy-constants.ts";
import {
  finalizeWorkspaceResult,
  type GitWorkspaceSummary,
  type GitWorkspacesResult,
  makeErrorSummary,
  makeSkippedSummary,
  parsePorcelainBlock,
  type RepoLocation,
} from "../core/porcelain.ts";
import { extractOriginSlugFromSanitizedConfig } from "../core/repo-slug.ts";
import { type ExecPort, execFailed, formatExecError } from "./exec.ts";
import { checkLocalCrossUserRepoSafety, crossUserBareCheckoutScope } from "./git-cross-user.ts";
import {
  checkLocalRepoConfig,
  type DiscoveryState,
  discoverLocalGitDirs,
  LOCAL_GIT_CONCURRENCY,
  localBareCheckoutScope,
  probeLocalGoneBranches,
} from "./git-discovery.ts";
import { withPrivateCrossUserGitDir } from "./git-private-dir.ts";
import {
  readTrustedGitLineEndingDefaults,
  type TrustedGitLineEndingDefaults,
} from "./git-trusted-defaults.ts";

function buildCrossUserStatusArgs(
  safeDir: string,
  trustedDefaults?: TrustedGitLineEndingDefaults,
): string[] {
  const args = [
    "-c",
    `safe.directory=${safeDir}`,
    "--no-optional-locks",
    "-c",
    "core.fsmonitor=false",
  ];
  if (trustedDefaults?.excludesFile !== undefined) {
    args.push("-c", `core.excludesFile=${trustedDefaults.excludesFile}`);
  }
  if (trustedDefaults?.attributesFile !== undefined) {
    args.push("-c", `core.attributesFile=${trustedDefaults.attributesFile}`);
  }
  args.push(
    `--work-tree=${safeDir}`,
    "status",
    "--porcelain=v2",
    "--branch",
    "--ignore-submodules=all",
  );
  return args;
}

interface LocalRepoInspectOptions {
  readonly exec: ExecPort;
  readonly timeoutMs: number;
  readonly allowCrossUser: boolean;
  readonly dirtyPathLimit: number | undefined;
  readonly trustedDefaults?: TrustedGitLineEndingDefaults | undefined;
}

async function inspectLocalCrossUserRepo(
  item: RepoLocation,
  options: LocalRepoInspectOptions,
): Promise<GitWorkspaceSummary> {
  const { exec, timeoutMs, dirtyPathLimit, trustedDefaults } = options;
  const safety = await checkLocalCrossUserRepoSafety(item.path);
  if (!safety.safe) {
    return makeSkippedSummary(item, UNSAFE_CROSS_USER_CONFIG_REASON);
  }
  const summary = await withPrivateCrossUserGitDir(
    safety,
    async (privateGit) => {
      const { env, safeDir } = privateGit;
      const repoSlug = extractOriginSlugFromSanitizedConfig(
        safety.sanitizedConfig,
        safety.sanitizedWorktreeConfig,
      );
      const bareScope = await crossUserBareCheckoutScope(item, safety, privateGit, exec, timeoutMs);
      if (bareScope !== undefined) {
        return makeErrorSummary(item, bareCheckoutError(bareScope), repoSlug);
      }
      const res = await exec.execFile("git", buildCrossUserStatusArgs(safeDir, trustedDefaults), {
        timeoutMs,
        env,
      });
      if (execFailed(res)) {
        return makeErrorSummary(item, formatExecError(res));
      }
      const gone = item.isWorktree
        ? undefined
        : await probeLocalGoneBranches(item.path, exec, timeoutMs, { safeDir, env });
      return parsePorcelainBlock(item.path, item.isWorktree, res.stdout.split(/\r?\n/), {
        goneBranchCount: gone?.ok ? gone.count : undefined,
        repoSlug,
        dirtyPathLimit,
      });
    },
    { exec, trustedDefaults },
  );
  return summary ?? makeSkippedSummary(item, UNSAFE_CROSS_USER_CONFIG_REASON);
}

async function inspectLocalRepo(
  item: RepoLocation,
  options: LocalRepoInspectOptions,
): Promise<GitWorkspaceSummary> {
  const { exec, timeoutMs, allowCrossUser, dirtyPathLimit } = options;
  if (allowCrossUser) {
    return await inspectLocalCrossUserRepo(item, options);
  }

  const cfgCheck = await checkLocalRepoConfig(item.path, exec, timeoutMs);
  if (cfgCheck.kind === "filter") {
    return makeSkippedSummary(item, FILTER_SKIP_REASON, cfgCheck.repoSlug);
  }
  if (cfgCheck.kind !== "ok") {
    return makeErrorSummary(item, `git config check failed: ${cfgCheck.detail}`);
  }

  const res = await exec.execFile(
    "git",
    [
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      "-C",
      item.path,
      "status",
      "--porcelain=v2",
      "--branch",
      "--ignore-submodules=all",
    ],
    { timeoutMs, env: { GIT_NO_LAZY_FETCH: "1" } },
  );
  if (res.exitCode === GIT_FATAL_EXIT && !res.timedOut && !res.truncated) {
    const scope = await localBareCheckoutScope(item, exec, timeoutMs);
    if (scope !== undefined) {
      return makeErrorSummary(item, bareCheckoutError(scope), cfgCheck.repoSlug);
    }
  }
  if (execFailed(res)) {
    return makeErrorSummary(item, formatExecError(res));
  }

  let goneBranchCount: number | undefined;
  if (!item.isWorktree) {
    const gone = await probeLocalGoneBranches(item.path, exec, timeoutMs);
    goneBranchCount = gone.ok ? gone.count : undefined;
  }
  return parsePorcelainBlock(item.path, item.isWorktree, res.stdout.split(/\r?\n/), {
    goneBranchCount,
    repoSlug: cfgCheck.repoSlug,
    dirtyPathLimit,
  });
}

export async function probeLocalWorkspaces(
  target: TargetConfig,
  roots: readonly string[],
  maxRepos: number,
  options: {
    readonly exec: ExecPort;
    readonly includeClean: boolean;
    readonly startedAt: number;
    readonly dirtyPathLimit: number | undefined;
  },
): Promise<GitWorkspacesResult> {
  const state: DiscoveryState = { seen: new Set(), out: [], limit: maxRepos + 1 };
  const unavailableRoots: string[] = [];
  for (const root of roots) {
    if (!(await discoverLocalGitDirs(root, 0, state))) {
      unavailableRoots.push(root);
    }
  }

  const repos = state.out.slice(0, maxRepos);
  const all: GitWorkspaceSummary[] = [];
  const perRepoTimeout = Math.min(4000, target.timeoutMs);
  const allowCrossUser = Boolean(target.allowCrossUserGitRepos);
  const trustedDefaults =
    allowCrossUser && repos.length > 0
      ? await readTrustedGitLineEndingDefaults(options.exec, perRepoTimeout)
      : undefined;
  let cursor = 0;
  const workerCount = Math.min(LOCAL_GIT_CONCURRENCY, repos.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < repos.length) {
      const item = repos[cursor];
      cursor += 1;
      if (item !== undefined) {
        all.push(
          await inspectLocalRepo(item, {
            exec: options.exec,
            timeoutMs: perRepoTimeout,
            allowCrossUser,
            dirtyPathLimit: options.dirtyPathLimit,
            trustedDefaults,
          }),
        );
      }
    }
  });
  await Promise.all(workers);

  return finalizeWorkspaceResult(target, all, unavailableRoots, {
    includeClean: options.includeClean,
    durationMs: Date.now() - options.startedAt,
    truncated: state.out.length > maxRepos,
  });
}
