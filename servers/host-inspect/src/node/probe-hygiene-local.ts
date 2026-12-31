import { hostIdentity, type TargetConfig } from "../core/config-types.ts";
import {
  buildJournalctlRecentErrorArgs,
  buildSystemdFailedUnitsArgs,
  type GoneBranchesHygiene,
  type HostHygieneResult,
  JOURNAL_ERR_CAP,
  MAX_HYGIENE_REPOS,
  nonEmptyLines,
  type PosixGoneAccumulator,
  type SystemdUnitType,
  type SystemdUserHygiene,
  sortGoneRepos,
} from "../core/hygiene-types.ts";
import { type ExecPort, execFailed, firstNonEmptyLine, formatExecError } from "./exec.ts";
import { checkLocalCrossUserRepoSafety } from "./git-cross-user.ts";
import {
  checkLocalRepoConfig,
  type DiscoveryState,
  discoverLocalGitDirs,
  LOCAL_GIT_CONCURRENCY,
  probeLocalGoneBranches,
} from "./git-discovery.ts";
import { withPrivateCrossUserGitDir } from "./git-private-dir.ts";

interface LocalGoneContext {
  readonly exec: ExecPort;
  readonly timeoutMs: number;
  readonly allowCrossUser: boolean;
}

async function probeLocalSystemd(
  exec: ExecPort,
  timeoutMs: number,
  unitTypes: readonly SystemdUnitType[],
): Promise<SystemdUserHygiene> {
  const timers = await exec.execFile(
    "systemctl",
    ["--user", "list-timers", "--all", "--no-legend", "--no-pager"],
    { timeoutMs },
  );
  if (execFailed(timers)) {
    return {
      available: false,
      totalTimers: 0,
      failedUnitCount: 0,
      failedUnits: [],
      note: firstNonEmptyLine(timers.stderr) ?? formatExecError(timers),
    };
  }

  const [failedRes, journalRes] = await Promise.all([
    exec.execFile("systemctl", buildSystemdFailedUnitsArgs(unitTypes), { timeoutMs }),
    exec.execFile("journalctl", buildJournalctlRecentErrorArgs(unitTypes), { timeoutMs }),
  ]);

  const failedUnits = execFailed(failedRes)
    ? []
    : nonEmptyLines(failedRes.stdout)
        .map((line) => line.split(/\s+/)[0] ?? "")
        .filter((unit) => unit !== "");
  const recentFailureCount = execFailed(journalRes)
    ? undefined
    : nonEmptyLines(journalRes.stdout).length;
  const recentFailureCapped =
    recentFailureCount !== undefined && recentFailureCount >= JOURNAL_ERR_CAP;

  return {
    available: true,
    unitTypes,
    totalTimers: nonEmptyLines(timers.stdout).length,
    failedUnitCount: failedUnits.length,
    failedUnits,
    ...(recentFailureCount === undefined ? {} : { recentFailureCount }),
    ...(recentFailureCapped ? { recentFailureCapped: true } : {}),
  };
}

function recordGoneOutcome(
  repoPath: string,
  gone:
    | { readonly ok: true; readonly count: number }
    | { readonly ok: false; readonly accessDenied: boolean },
  acc: PosixGoneAccumulator,
): void {
  if (!gone.ok) {
    if (gone.accessDenied) {
      acc.accessDeniedCount += 1;
    } else {
      acc.failedCount += 1;
    }
    return;
  }
  acc.scannedCount += 1;
  if (gone.count > 0) {
    acc.totalGoneBranches += gone.count;
    acc.repos.push({ path: repoPath, goneCount: gone.count });
  }
}

async function inspectLocalCrossUserGoneRepo(
  repoPath: string,
  ctx: LocalGoneContext,
  acc: PosixGoneAccumulator,
): Promise<void> {
  const safety = await checkLocalCrossUserRepoSafety(repoPath);
  if (!safety.safe) {
    acc.skippedCount += 1;
    return;
  }
  const gone = await withPrivateCrossUserGitDir(
    safety,
    ({ env, safeDir }) =>
      probeLocalGoneBranches(repoPath, ctx.exec, ctx.timeoutMs, { safeDir, env }),
    { exec: ctx.exec },
  );
  if (gone === undefined) {
    acc.skippedCount += 1;
    return;
  }
  recordGoneOutcome(repoPath, gone, acc);
}

async function inspectLocalGoneRepo(
  repoPath: string,
  ctx: LocalGoneContext,
  acc: PosixGoneAccumulator,
): Promise<void> {
  if (ctx.allowCrossUser) {
    await inspectLocalCrossUserGoneRepo(repoPath, ctx, acc);
    return;
  }
  const cfg = await checkLocalRepoConfig(repoPath, ctx.exec, ctx.timeoutMs);
  if (cfg.kind === "filter") {
    acc.skippedCount += 1;
    return;
  }
  if (cfg.kind === "access-denied") {
    acc.accessDeniedCount += 1;
    return;
  }
  if (cfg.kind === "error") {
    acc.failedCount += 1;
    return;
  }
  recordGoneOutcome(repoPath, await probeLocalGoneBranches(repoPath, ctx.exec, ctx.timeoutMs), acc);
}

async function probeLocalGoneRoot(
  reposRoot: string,
  ctx: LocalGoneContext,
): Promise<GoneBranchesHygiene> {
  const state: DiscoveryState = { seen: new Set(), out: [], limit: MAX_HYGIENE_REPOS };
  if (!(await discoverLocalGitDirs(reposRoot, 0, state))) {
    return {
      scannedCount: 0,
      totalGoneBranches: 0,
      skippedCount: 0,
      accessDeniedCount: 0,
      failedCount: 0,
      unavailableRoot: reposRoot,
      repos: [],
    };
  }
  const canonical = state.out.filter((item) => !item.isWorktree);
  const acc: PosixGoneAccumulator = {
    scannedCount: 0,
    totalGoneBranches: 0,
    skippedCount: 0,
    accessDeniedCount: 0,
    failedCount: 0,
    repos: [],
  };
  const perRepoCtx: LocalGoneContext = { ...ctx, timeoutMs: Math.min(4000, ctx.timeoutMs) };
  let cursor = 0;
  const workerCount = Math.min(LOCAL_GIT_CONCURRENCY, canonical.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < canonical.length) {
      const item = canonical[cursor];
      cursor += 1;
      if (item !== undefined) {
        await inspectLocalGoneRepo(item.path, perRepoCtx, acc);
      }
    }
  });
  await Promise.all(workers);

  return {
    scannedCount: acc.scannedCount,
    totalGoneBranches: acc.totalGoneBranches,
    skippedCount: acc.skippedCount,
    accessDeniedCount: acc.accessDeniedCount,
    failedCount: acc.failedCount,
    repos: sortGoneRepos(acc.repos),
  };
}

export async function probeLocalPosixHygiene(
  target: TargetConfig,
  exec: ExecPort,
  systemdUnitTypes: readonly SystemdUnitType[],
  startedAt: number,
): Promise<HostHygieneResult> {
  const [systemdUser, goneBranches] = await Promise.all([
    target.os === "linux" ? probeLocalSystemd(exec, target.timeoutMs, systemdUnitTypes) : undefined,
    target.reposRoot === undefined
      ? undefined
      : probeLocalGoneRoot(target.reposRoot, {
          exec,
          timeoutMs: target.timeoutMs,
          allowCrossUser: Boolean(target.allowCrossUserGitRepos),
        }),
  ]);
  return {
    ...hostIdentity(target),
    online: true,
    durationMs: Date.now() - startedAt,
    ...(systemdUser === undefined ? {} : { systemdUser }),
    ...(goneBranches === undefined ? {} : { goneBranches }),
  };
}
