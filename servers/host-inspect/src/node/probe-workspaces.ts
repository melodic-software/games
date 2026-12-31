import type { TargetConfig } from "../core/config-types.ts";
import {
  collectRoots,
  DEFAULT_MAX_DIRTY_PATHS,
  DEFAULT_MAX_REPOS,
  finalizeWorkspaceResult,
  type GitWorkspacesResult,
  MAX_DIRTY_PATHS,
  MAX_REPOS_LIMIT,
} from "../core/porcelain.ts";
import { parseRemoteOutput } from "../core/workspace-remote-parse.ts";
import { type ExecPort, execFailed, formatExecError, nodeExecPort } from "./exec.ts";
import { probeLocalWorkspaces } from "./probe-workspaces-local.ts";
import { buildPosixWorkspaceCommand } from "./probe-workspaces-posix.ts";
import { buildWindowsWorkspaceScript } from "./probe-workspaces-windows.ts";
import { runPowerShellProbe, runRemotePosixProbe } from "./remote-exec.ts";

export interface ProbeWorkspacesOptions {
  readonly exec?: ExecPort | undefined;
  readonly includeClean?: boolean | undefined;
  readonly maxRepos?: number | undefined;
  readonly includeDirtyPaths?: boolean | undefined;
  readonly maxDirtyPaths?: number | undefined;
}

export async function probeGitWorkspaces(
  target: TargetConfig,
  options: ProbeWorkspacesOptions = {},
): Promise<GitWorkspacesResult> {
  const exec = options.exec ?? nodeExecPort;
  const startedAt = Date.now();
  const roots = collectRoots(target);
  const maxRepos = Math.max(1, Math.min(MAX_REPOS_LIMIT, options.maxRepos ?? DEFAULT_MAX_REPOS));
  const includeClean = options.includeClean ?? false;
  const maxDirtyPaths = Math.max(
    1,
    Math.min(MAX_DIRTY_PATHS, options.maxDirtyPaths ?? DEFAULT_MAX_DIRTY_PATHS),
  );
  const dirtyPathLimit = options.includeDirtyPaths ? maxDirtyPaths : undefined;

  if (roots.length === 0) {
    return finalizeWorkspaceResult(target, [], [], {
      includeClean,
      durationMs: Date.now() - startedAt,
      truncated: false,
    });
  }

  if (target.transport === "local") {
    return await probeLocalWorkspaces(target, roots, maxRepos, {
      exec,
      includeClean,
      startedAt,
      dirtyPathLimit,
    });
  }

  const allowCrossUser = Boolean(target.allowCrossUserGitRepos);
  const res =
    target.transport === "wsl-interop" || target.os === "windows"
      ? await runPowerShellProbe(
          exec,
          target,
          buildWindowsWorkspaceScript(roots, maxRepos, allowCrossUser, dirtyPathLimit),
        )
      : await runRemotePosixProbe(
          exec,
          target,
          buildPosixWorkspaceCommand(roots, maxRepos, target.os, allowCrossUser, dirtyPathLimit),
        );

  const durationMs = Date.now() - startedAt;
  const parsed = parseRemoteOutput(res.stdout, maxRepos, dirtyPathLimit);

  const failed = execFailed(res);
  const canReturnPartial =
    (res.timedOut || res.truncated) &&
    (parsed.truncated || parsed.workspaces.length > 0 || parsed.unavailableRoots.length > 0);
  if (failed && !canReturnPartial) {
    return {
      target: target.name,
      online: false,
      durationMs,
      error: formatExecError(res),
      truncated: false,
      scannedCount: 0,
      failedCount: 0,
      workspaces: [],
    };
  }

  return finalizeWorkspaceResult(target, parsed.workspaces, parsed.unavailableRoots, {
    includeClean,
    durationMs,
    truncated: parsed.truncated,
    ...(failed ? { error: formatExecError(res) } : {}),
  });
}
