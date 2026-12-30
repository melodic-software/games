import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import type { CapabilityAdvisory } from "../core/artifact-model.ts";
import type {
  CommandProbeHit,
  CommandProbePort,
  DownloadStrategy,
  ProcessRunnerPort,
} from "../core/ports.ts";
import { createProcessRunner } from "./process-runner.ts";

export const EXIT_MISSING_DEPENDENCY = 2;
export type DependencyMode = "required_fail_fast" | "preferred_graceful_degrade";

export interface ToolRequirement {
  readonly id: string;
  readonly binary: string;
  readonly args: readonly string[];
  readonly mode: DependencyMode;
  readonly installHint: string;
  readonly purpose: string;
}

export interface ToolCheckResult {
  readonly ok: boolean;
  readonly id: string;
  readonly binary: string;
  readonly mode: DependencyMode;
  readonly resolvedPath?: string | undefined;
  readonly version?: string | undefined;
  readonly reason?: string | undefined;
  readonly installHint: string;
  readonly purpose: string;
}

export type PullCapabilityReport =
  | {
      readonly ok: true;
      readonly strategy: DownloadStrategy;
      readonly checks: readonly ToolCheckResult[];
      readonly advisory?: CapabilityAdvisory | undefined;
    }
  | {
      readonly ok: false;
      readonly exitCode: typeof EXIT_MISSING_DEPENDENCY;
      readonly checks: readonly ToolCheckResult[];
      readonly message: string;
    };

const VERSION_PATTERN = /(\d+(?:\.\d+)+)/;
const PROBE_TIMEOUT_MS = 10_000;

export const GH_CLI_REQUIREMENT: ToolRequirement = {
  id: "gh",
  binary: "gh",
  args: ["--version"],
  mode: "required_fail_fast",
  installHint: "brew install gh  (or https://cli.github.com/)",
  purpose: "GitHub CLI artifact listing and download",
};

export const GH_RUN_DOWNLOAD_REQUIREMENT: ToolRequirement = {
  id: "gh-run-download",
  binary: "gh",
  args: ["run", "download", "--help"],
  mode: "preferred_graceful_degrade",
  installHint: "gh upgrade  (or https://cli.github.com/)",
  purpose: "native GitHub Actions artifact download",
};

export const GH_API_REQUIREMENT: ToolRequirement = {
  id: "gh-api",
  binary: "gh",
  args: ["api", "--help"],
  mode: "required_fail_fast",
  installHint: "brew install gh  (or https://cli.github.com/)",
  purpose: "GitHub REST API artifact archive fallback",
};

function canExecute(candidate: string): boolean {
  try {
    if (!statSync(candidate).isFile()) {
      return false;
    }
    accessSync(candidate, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function searchPath(binary: string, rawPath: string): string | undefined {
  if (binary.includes("/") || binary.includes("\\")) {
    return canExecute(binary) ? binary : undefined;
  }
  const exts = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of rawPath.split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const full = join(folder, `${binary}${ext}`);
      if (canExecute(full)) {
        return full;
      }
    }
  }
  return undefined;
}

export function createBinaryProbe(
  runner: ProcessRunnerPort = createProcessRunner(),
  env: NodeJS.ProcessEnv = process.env,
): CommandProbePort {
  const resolveBinary = async (binary: string): Promise<string | undefined> =>
    searchPath(binary, env.PATH ?? "");

  const probeCommand = async (
    binary: string,
    args: readonly string[],
    versionPattern = VERSION_PATTERN,
  ): Promise<CommandProbeHit> => {
    const binaryPath = await resolveBinary(binary);
    if (!binaryPath) {
      return { available: false, detail: `${binary} not found on PATH` };
    }
    const outcome = await runner.exec(binaryPath, args, { timeoutMs: PROBE_TIMEOUT_MS, env });
    if (outcome.notFound || outcome.code !== 0) {
      return {
        available: false,
        binaryPath,
        detail: outcome.stderrText.trim() || outcome.stdoutText.trim() || `exit ${outcome.code}`,
      };
    }
    const match = versionPattern.exec(`${outcome.stdoutText}\n${outcome.stderrText}`);
    const version = match?.[1] ?? match?.[0];
    return { available: true, binaryPath, version };
  };

  return { resolveBinary, probeCommand };
}

async function runRequirementCheck(
  req: ToolRequirement,
  probe: CommandProbePort,
): Promise<ToolCheckResult> {
  const hit = await probe.probeCommand(req.binary, req.args);
  if (!hit.available) {
    return {
      ok: false,
      id: req.id,
      binary: req.binary,
      mode: req.mode,
      reason: hit.detail ?? `missing binary "${req.binary}"`,
      installHint: req.installHint,
      purpose: req.purpose,
    };
  }
  return {
    ok: true,
    id: req.id,
    binary: req.binary,
    mode: req.mode,
    resolvedPath: hit.binaryPath ?? req.binary,
    version: hit.version,
    installHint: req.installHint,
    purpose: req.purpose,
  };
}

export const formatRequirementFailure = (check: ToolCheckResult): string =>
  `Missing dependency "${check.binary}" (${check.purpose}): ${check.reason ?? "unavailable"}\nInstall: ${check.installHint}`;

export async function probePullCapabilities(
  probe: CommandProbePort = createBinaryProbe(),
): Promise<PullCapabilityReport> {
  const ghCheck = await runRequirementCheck(GH_CLI_REQUIREMENT, probe);
  if (!ghCheck.ok) {
    return {
      ok: false,
      exitCode: EXIT_MISSING_DEPENDENCY,
      checks: [ghCheck],
      message: formatRequirementFailure(ghCheck),
    };
  }
  const runDownloadCheck = await runRequirementCheck(GH_RUN_DOWNLOAD_REQUIREMENT, probe);
  if (runDownloadCheck.ok) {
    return { ok: true, strategy: "run_download", checks: [ghCheck, runDownloadCheck] };
  }
  const apiCheck = await runRequirementCheck(GH_API_REQUIREMENT, probe);
  if (!apiCheck.ok) {
    return {
      ok: false,
      exitCode: EXIT_MISSING_DEPENDENCY,
      checks: [ghCheck, runDownloadCheck, apiCheck],
      message: formatRequirementFailure(apiCheck),
    };
  }
  return {
    ok: true,
    strategy: "api_zip",
    checks: [ghCheck, runDownloadCheck, apiCheck],
    advisory: {
      code: "preferred_unavailable",
      preferred: "gh run download",
      fallback: "gh api",
      tradeOff: "downloads raw artifact zip bytes over REST API instead of native gh run download",
      installHint: GH_RUN_DOWNLOAD_REQUIREMENT.installHint,
      reason: runDownloadCheck.reason ?? "gh run download subcommand unavailable",
    },
  };
}
