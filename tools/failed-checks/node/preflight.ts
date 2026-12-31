import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import {
  type CapabilityMode,
  EXIT_PRECONDITION,
  formatMissingDependency,
  type ProbeResult,
  runPreflight,
} from "@melodic-software/command-runtime/preflight";

import type { ProcessRunnerPort } from "../core/ports.ts";
import { createNodeProcessRunner } from "./process-exec.ts";

export { createNodeProcessRunner, EXIT_PRECONDITION };

const PROBE_TIMEOUT_MS = 8_000;
const VERSION_PATTERN = /(\d+(?:\.\d+)+)/;
const HAS_PATH_SEP = /[\\/]/;
const GH_PURPOSE = "GitHub CLI inspection of failed workflow logs and check-run annotations";
const GH_INSTALL_HINT = "Install: https://cli.github.com/ (e.g. brew install gh or apt install gh)";

export type GhCapabilityCheck =
  | {
      readonly ok: true;
      readonly binary: "gh";
      readonly mode: Extract<CapabilityMode, "required_fail_fast">;
      readonly resolvedPath: string;
      readonly version?: string | undefined;
    }
  | {
      readonly ok: false;
      readonly binary: "gh";
      readonly mode: Extract<CapabilityMode, "required_fail_fast">;
      readonly exitCode: typeof EXIT_PRECONDITION;
      readonly reason: string;
      readonly installHint: string;
    };

export interface PreflightReport {
  readonly ok: boolean;
  readonly gh: GhCapabilityCheck;
}

function canExecuteRegularFile(filePath: string): boolean {
  try {
    if (!statSync(filePath).isFile()) {
      return false;
    }
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function locateBinary(name: string, pathEnv: string): string | undefined {
  if (HAS_PATH_SEP.test(name)) {
    return canExecuteRegularFile(name) ? name : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of pathEnv.split(delimiter).filter(Boolean)) {
    const found = suffixes.map((s) => join(folder, `${name}${s}`)).find(canExecuteRegularFile);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

async function probeGhVersion(
  runner: ProcessRunnerPort,
  env: Readonly<Record<string, string | undefined>>,
): Promise<ProbeResult> {
  const resolvedPath = locateBinary("gh", env.PATH ?? "");
  if (resolvedPath === undefined) {
    return { available: false, detail: "gh not found on PATH" };
  }
  const res = await runner.run({
    command: resolvedPath,
    args: ["--version"],
    timeoutMs: PROBE_TIMEOUT_MS,
    env,
  });
  if (res.missingBinary || res.exitCode !== 0) {
    return {
      available: false,
      detail: res.stderr.trim() || res.stdout.trim() || `exit ${res.exitCode}`,
    };
  }
  const version = VERSION_PATTERN.exec(`${res.stdout}\n${res.stderr}`)?.[1];
  return { available: true, resolvedPath, ...(version === undefined ? {} : { version }) };
}

export async function probeGhCapability(
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<GhCapabilityCheck> {
  const outcome = await runPreflight([
    {
      id: "gh",
      name: "gh",
      purpose: GH_PURPOSE,
      mode: "required_fail_fast",
      installHint: GH_INSTALL_HINT,
      probe: () => probeGhVersion(runner, env),
    },
  ]);
  const check = outcome.checks[0];
  return check?.status === "available"
    ? {
        ok: true,
        binary: "gh",
        mode: "required_fail_fast",
        resolvedPath: check.resolvedPath ?? "gh",
        ...(check.version === undefined ? {} : { version: check.version }),
      }
    : {
        ok: false,
        binary: "gh",
        mode: "required_fail_fast",
        exitCode: EXIT_PRECONDITION,
        reason: check?.status === "missing" ? check.failure.reason : "gh not found on PATH",
        installHint: GH_INSTALL_HINT,
      };
}

export async function probeFailedChecksCapabilities(
  runner: ProcessRunnerPort = createNodeProcessRunner(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<PreflightReport> {
  const gh = await probeGhCapability(runner, env);
  return { ok: gh.ok, gh };
}

export const formatMissingGh = (check: Extract<GhCapabilityCheck, { ok: false }>): string =>
  formatMissingDependency({
    id: "gh",
    name: check.binary,
    mode: check.mode,
    purpose: GH_PURPOSE,
    reason: check.reason,
    installHint: check.installHint,
    exitCode: check.exitCode,
  });
