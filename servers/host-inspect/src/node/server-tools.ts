import { errorResponse, structuredJsonResponse } from "@melodic-software/mcp-skills/sdk";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { ResolvedHostInspectConfig, TargetConfig } from "../core/config-types.ts";
import { DEFAULT_SYSTEMD_UNIT_TYPES, SYSTEMD_UNIT_TYPES } from "../core/hygiene-types.ts";
import {
  DEFAULT_MAX_DIRTY_PATHS,
  DEFAULT_MAX_REPOS,
  MAX_DIRTY_PATHS,
  MAX_REPOS_LIMIT,
} from "../core/porcelain.ts";
import {
  LIST_TARGETS_OUTPUT_SCHEMA,
  PROBE_RESULTS_OUTPUT_SCHEMA,
  READ_ONLY_ANNOTATIONS,
  selectServerTargets,
  WORKSPACE_RESULTS_OUTPUT_SCHEMA,
} from "../core/server-schemas.ts";
import { type ExecPort, execFailed, formatExecError } from "./exec.ts";
import { probeHostHealth } from "./probe-health.ts";
import { probeHostHygiene } from "./probe-hygiene.ts";
import { probeActiveProcesses } from "./probe-processes.ts";
import { probeGitWorkspaces } from "./probe-workspaces.ts";
import { runPowerShellProbe, runSshProbe } from "./remote-exec.ts";

async function checkTargetReachability(
  target: TargetConfig,
  exec: ExecPort,
): Promise<{ readonly reachable: boolean; readonly latencyMs: number; readonly error?: string }> {
  const startedAt = Date.now();
  if (target.transport === "local") {
    return { reachable: true, latencyMs: Date.now() - startedAt };
  }
  const res =
    target.transport === "wsl-interop"
      ? await runPowerShellProbe(exec, target, "Write-Output 'host-inspect-ok'")
      : await runSshProbe(exec, target, "echo host-inspect-ok");
  const latencyMs = Date.now() - startedAt;
  if (execFailed(res)) {
    return { reachable: false, latencyMs, error: formatExecError(res) };
  }
  return { reachable: true, latencyMs };
}

export function registerHostInspectTools(
  server: McpServer,
  resolveConfig: () => Promise<ResolvedHostInspectConfig>,
  exec: ExecPort,
): void {
  const probeTargets = async (
    targetName: string | undefined,
    probe: (target: TargetConfig) => Promise<unknown>,
  ) => {
    try {
      const config = await resolveConfig();
      const selected = selectServerTargets(config, targetName);
      if (!selected.ok) {
        return errorResponse(selected.message);
      }
      const results = await Promise.all(selected.targets.map((target) => probe(target)));
      return structuredJsonResponse({ configSource: config.source, results });
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : String(error));
    }
  };

  server.registerTool(
    "host_inspect_list_targets",
    {
      description:
        "Lists configured inspection targets (or implicit local host) with optional live SSH reachability check.",
      inputSchema: {
        checkReachability: z
          .boolean()
          .optional()
          .describe("When true, probes each target on demand for live reachability and latency."),
      },
      outputSchema: LIST_TARGETS_OUTPUT_SCHEMA,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ checkReachability }) => {
      try {
        const config = await resolveConfig();
        const targets = await Promise.all(
          config.targets.map(async (target) => {
            const base = {
              name: target.name,
              ...(target.label === undefined ? {} : { label: target.label }),
              transport: target.transport,
              os: target.os,
              hasReposRoot: target.reposRoot !== undefined,
              worktreeRootCount: target.worktreeRoots.length,
            };
            if (!checkReachability) {
              return base;
            }
            const status = await checkTargetReachability(target, exec);
            return { ...base, ...status };
          }),
        );
        return structuredJsonResponse({ configSource: config.source, targets });
      } catch (error) {
        return errorResponse(error instanceof Error ? error.message : String(error));
      }
    },
  );

  server.registerTool(
    "host_inspect_get_health",
    {
      description:
        "Returns on-demand OS, kernel, uptime, CPU/load, memory, disk, and battery/AC health. Omit target to query all configured hosts concurrently.",
      inputSchema: {
        target: z
          .string()
          .optional()
          .describe("Optional target name from host_inspect_list_targets."),
      },
      outputSchema: PROBE_RESULTS_OUTPUT_SCHEMA,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ target }) => probeTargets(target, (item) => probeHostHealth(item, { exec })),
  );

  server.registerTool(
    "host_inspect_get_active_processes",
    {
      description:
        "Returns top active processes (pid, name, cpuPercent, memoryMb, elapsed) with command-line arguments and environment variables strictly redacted.",
      inputSchema: {
        target: z
          .string()
          .optional()
          .describe("Optional target name from host_inspect_list_targets."),
        filter: z
          .string()
          .optional()
          .describe("Optional case-insensitive process name substring filter."),
        sortBy: z.enum(["cpu", "memory"]).optional().describe("Sort order (default: cpu)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Maximum processes per target (default: 20)."),
      },
      outputSchema: PROBE_RESULTS_OUTPUT_SCHEMA,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ target, filter, sortBy, limit }) =>
      probeTargets(target, (item) => probeActiveProcesses(item, { exec, filter, sortBy, limit })),
  );

  server.registerTool(
    "host_inspect_get_git_workspaces",
    {
      description:
        "Returns read-only Git repository and linked worktree status (branch, dirty count, ahead/behind) under configured roots with zero network fetches. Targets with more than maxRepos repositories report truncated=true and partial=true.",
      inputSchema: {
        target: z
          .string()
          .optional()
          .describe("Optional target name from host_inspect_list_targets."),
        includeClean: z
          .boolean()
          .optional()
          .describe(
            "When false (default), omits clean repositories on main/master with no ahead/behind delta.",
          ),
        maxRepos: z
          .number()
          .int()
          .min(1)
          .max(MAX_REPOS_LIMIT)
          .default(DEFAULT_MAX_REPOS)
          .describe(`Maximum repositories to inspect per target (default: ${DEFAULT_MAX_REPOS}).`),
        includeDirtyPaths: z
          .boolean()
          .optional()
          .describe(
            "When true, adds repo-relative dirtyPaths (never contents) and dirtyPathsTruncated to each inspected repository (default: false).",
          ),
        maxDirtyPaths: z
          .number()
          .int()
          .min(1)
          .max(MAX_DIRTY_PATHS)
          .optional()
          .describe(
            `Maximum dirty paths per repository when includeDirtyPaths is true (default: ${DEFAULT_MAX_DIRTY_PATHS}).`,
          ),
      },
      outputSchema: WORKSPACE_RESULTS_OUTPUT_SCHEMA,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ target, includeClean, maxRepos, includeDirtyPaths, maxDirtyPaths }) =>
      probeTargets(target, (item) =>
        probeGitWorkspaces(item, {
          exec,
          includeClean,
          maxRepos,
          includeDirtyPaths,
          maxDirtyPaths,
        }),
      ),
  );

  server.registerTool(
    "host_inspect_get_hygiene",
    {
      description:
        "Returns on-demand read-only host hygiene summaries: systemd user timers, failed units, and 24-hour journal errors (scoped by systemdUnitTypes) on Linux, WSL/Docker VHDX files and Scheduled Tasks on Windows, and stale [gone] local Git branches across configured reposRoot with zero network fetches.",
      inputSchema: {
        target: z
          .string()
          .optional()
          .describe("Optional target name from host_inspect_list_targets."),
        systemdUnitTypes: z
          .array(z.enum(SYSTEMD_UNIT_TYPES))
          .min(1)
          .max(SYSTEMD_UNIT_TYPES.length)
          .optional()
          .describe(
            `Optional Linux systemd user unit types to include in failed-unit and 24-hour journal error checks (default: ${DEFAULT_SYSTEMD_UNIT_TYPES.join(", ")}). Deduplicated in canonical order (${SYSTEMD_UNIT_TYPES.join(", ")}). Ignored on non-Linux targets.`,
          ),
        taskAuthor: z
          .string()
          .max(120)
          .optional()
          .describe(
            "Optional case-insensitive substring filter for Windows Scheduled Task Author.",
          ),
        includeHealthyTasks: z
          .boolean()
          .optional()
          .describe(
            "When false (default), lists only Windows Scheduled Tasks whose LastTaskResult indicates failure (excluding 0 and informational SCHED_S_* codes: running, ready, disabled, never-run); when true, includes healthy matching tasks.",
          ),
      },
      outputSchema: PROBE_RESULTS_OUTPUT_SCHEMA,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ target, systemdUnitTypes, taskAuthor, includeHealthyTasks }) =>
      probeTargets(target, (item) =>
        probeHostHygiene(item, { exec, systemdUnitTypes, taskAuthor, includeHealthyTasks }),
      ),
  );
}
