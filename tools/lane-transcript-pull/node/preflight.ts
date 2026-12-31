import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import {
  type CapabilityAdvisory,
  type DependencyCheck,
  type DependencyProbe,
  EXIT_PRECONDITION,
  runPreflight,
} from "@melodic-software/command-runtime/preflight";

import type {
  CommandProbeHit,
  CommandProbePort,
  DownloadStrategy,
  ProcessRunnerPort,
} from "../core/ports.ts";
import { createProcessRunner } from "./process-runner.ts";

export const EXIT_MISSING_DEPENDENCY = EXIT_PRECONDITION;

export type PullCapabilityReport =
  | {
      readonly ok: true;
      readonly strategy: DownloadStrategy;
      readonly checks: readonly DependencyCheck[];
      readonly advisory?: CapabilityAdvisory | undefined;
    }
  | {
      readonly ok: false;
      readonly exitCode: typeof EXIT_MISSING_DEPENDENCY;
      readonly checks: readonly DependencyCheck[];
      readonly message: string;
    };

const VERSION_PATTERN = /(\d+(?:\.\d+)+)/;
const PROBE_TIMEOUT_MS = 10_000;
const GH_INSTALL_HINT = "brew install gh  (or https://cli.github.com/)";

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
    const found = exts.map((ext) => join(folder, `${binary}${ext}`)).find(canExecute);
    if (found !== undefined) {
      return found;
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
    return { available: true, binaryPath, version: match?.[1] ?? match?.[0] };
  };
  return { resolveBinary, probeCommand };
}

const commandProbe =
  (probe: CommandProbePort, binary: string, args: readonly string[]): DependencyProbe =>
  async () => {
    const hit = await probe.probeCommand(binary, args);
    return hit.available
      ? { available: true, resolvedPath: hit.binaryPath ?? binary, version: hit.version }
      : { available: false, detail: hit.detail ?? `missing binary "${binary}"` };
  };

export async function probePullCapabilities(
  probe: CommandProbePort = createBinaryProbe(),
): Promise<PullCapabilityReport> {
  const gh = await runPreflight([
    {
      id: "gh",
      name: "gh",
      purpose: "GitHub CLI artifact listing and download",
      mode: "required_fail_fast",
      installHint: GH_INSTALL_HINT,
      probe: commandProbe(probe, "gh", ["--version"]),
    },
  ]);
  if (!gh.ok) {
    return { ok: false, exitCode: gh.exitCode, checks: gh.checks, message: gh.message };
  }
  const dl = await runPreflight([
    {
      id: "gh-run-download",
      name: "gh run download",
      purpose: "native GitHub Actions artifact download",
      mode: "preferred_graceful_degrade",
      fallback: "gh api",
      tradeOff: "downloads raw artifact zip bytes over REST API instead of native gh run download",
      installHint: "gh upgrade  (or https://cli.github.com/)",
      probe: commandProbe(probe, "gh", ["run", "download", "--help"]),
    },
  ]);
  if (dl.checks[0]?.status === "available") {
    return { ok: true, strategy: "run_download", checks: [...gh.checks, ...dl.checks] };
  }
  const api = await runPreflight([
    {
      id: "gh-api",
      name: "gh",
      purpose: "GitHub REST API artifact archive fallback",
      mode: "required_fail_fast",
      installHint: GH_INSTALL_HINT,
      probe: commandProbe(probe, "gh", ["api", "--help"]),
    },
  ]);
  const checks = [...gh.checks, ...dl.checks, ...api.checks];
  if (!api.ok) {
    return { ok: false, exitCode: api.exitCode, checks, message: api.message };
  }
  return { ok: true, strategy: "api_zip", checks, advisory: dl.advisories[0] };
}
