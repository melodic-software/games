import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import type {
  BinaryProbePort,
  CapabilityAdvisory,
  ProbeResult,
  ProcessRunnerPort,
} from "../core/ports.ts";
import { createSubprocessRunner } from "./process-exec.ts";

export const EXIT_MISSING_DEPENDENCY = 2;
export type DependencyMode = "opt_in_fail_fast" | "preferred_graceful_degrade";

export interface DependencySpec {
  readonly id: string;
  readonly binary: string;
  readonly mode: DependencyMode;
  readonly versionArgs: readonly string[];
  readonly installHint: string;
  readonly purpose: string;
}
export interface DependencyFailure {
  readonly ok: false;
  readonly id: string;
  readonly binary: string;
  readonly mode: DependencyMode;
  readonly exitCode: typeof EXIT_MISSING_DEPENDENCY;
  readonly reason: string;
  readonly installHint: string;
  readonly purpose: string;
}
export type DependencyCheck =
  | {
      readonly ok: true;
      readonly id: string;
      readonly binary: string;
      readonly resolvedPath: string;
      readonly version?: string;
    }
  | DependencyFailure;

export interface ScannerProbeReport {
  readonly mode: "gitleaks" | "vendored-catalog";
  readonly check: DependencyCheck;
  readonly advisory?: CapabilityAdvisory;
}
export interface OcrProbeReport {
  readonly ok: boolean;
  readonly checks: readonly DependencyCheck[];
  readonly failures: readonly DependencyFailure[];
}

export const GITLEAKS_DEP: DependencySpec = {
  id: "gitleaks",
  binary: "gitleaks",
  mode: "preferred_graceful_degrade",
  versionArgs: ["version"],
  installHint: "brew install gitleaks  (or https://github.com/gitleaks/gitleaks/releases)",
  purpose: "external secret scanner enrichment via gitleaks stdin",
};
export const OCR_DEPS: readonly DependencySpec[] = [
  {
    id: "ffmpeg",
    binary: "ffmpeg",
    mode: "opt_in_fail_fast",
    versionArgs: ["-version"],
    installHint: "apt install ffmpeg  (or brew install ffmpeg)",
    purpose: "video frame sampling for ocr-scan",
  },
  {
    id: "tesseract",
    binary: "tesseract",
    mode: "opt_in_fail_fast",
    versionArgs: ["--version"],
    installHint: "apt install tesseract-ocr  (or brew install tesseract)",
    purpose: "optical character recognition for ocr-scan",
  },
];

const SEMVER_RE = /(\d+(?:\.\d+)+)/;
const PROBE_TIMEOUT_MS = 8_000;

function canExecute(filePath: string): boolean {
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

const PATH_SEP_RE = /[\\/]/;

function resolveExecutable(binary: string, pathVar: string): string | undefined {
  if (PATH_SEP_RE.test(binary)) {
    return canExecute(binary) ? binary : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of pathVar.split(delimiter)) {
    if (folder.length === 0) {
      continue;
    }
    const found = suffixes.map((s) => join(folder, `${binary}${s}`)).find(canExecute);
    if (found) {
      return found;
    }
  }
  return undefined;
}

export function createBinaryProbe(
  runner: ProcessRunnerPort = createSubprocessRunner(),
  env: NodeJS.ProcessEnv = process.env,
): BinaryProbePort {
  return {
    locate: async (binary) => resolveExecutable(binary, env.PATH ?? ""),
    checkVersion: async (binary, args, pattern = SEMVER_RE): Promise<ProbeResult> => {
      const resolvedPath = resolveExecutable(binary, env.PATH ?? "");
      if (!resolvedPath) {
        return { found: false, detail: `${binary} not found on PATH` };
      }
      const outcome = await runner.run({
        command: resolvedPath,
        args,
        timeoutMs: PROBE_TIMEOUT_MS,
        env,
      });
      if (outcome.missingBinary || outcome.exitCode !== 0) {
        return {
          found: false,
          resolvedPath,
          detail: outcome.stderr.trim() || outcome.stdout.trim() || `exit ${outcome.exitCode}`,
        };
      }
      const ver = pattern.exec(`${outcome.stdout}\n${outcome.stderr}`)?.[1];
      return ver ? { found: true, resolvedPath, version: ver } : { found: true, resolvedPath };
    },
  };
}

export async function probeDependency(
  spec: DependencySpec,
  probePort: BinaryProbePort = createBinaryProbe(),
): Promise<DependencyCheck> {
  const probe = await probePort.checkVersion(spec.binary, spec.versionArgs);
  if (probe.found) {
    const resolvedPath = probe.resolvedPath ?? spec.binary;
    const base = { ok: true as const, id: spec.id, binary: spec.binary, resolvedPath };
    return probe.version ? { ...base, version: probe.version } : base;
  }
  return {
    ok: false,
    id: spec.id,
    binary: spec.binary,
    mode: spec.mode,
    exitCode: EXIT_MISSING_DEPENDENCY,
    reason: probe.detail ?? `missing binary "${spec.binary}"`,
    installHint: spec.installHint,
    purpose: spec.purpose,
  };
}

export async function probeScannerCapability(
  probePort: BinaryProbePort = createBinaryProbe(),
): Promise<ScannerProbeReport> {
  const check = await probeDependency(GITLEAKS_DEP, probePort);
  if (check.ok) {
    return { mode: "gitleaks", check };
  }
  return {
    mode: "vendored-catalog",
    check,
    advisory: {
      code: "preferred_unavailable",
      preferred: "gitleaks CLI",
      fallback: "vendored gitleaks-rules.json catalog",
      tradeOff: "skips native gitleaks RE2 heuristics and uses compiled JS catalog rules only",
      installHint: GITLEAKS_DEP.installHint,
      reason: check.reason,
    },
  };
}

export async function probeOcrDependencies(
  probePort: BinaryProbePort = createBinaryProbe(),
): Promise<OcrProbeReport> {
  const checks = await Promise.all(OCR_DEPS.map((spec) => probeDependency(spec, probePort)));
  const failures = checks.filter((item): item is DependencyFailure => !item.ok);
  return { ok: failures.length === 0, checks, failures };
}

export const formatMissingDependency = (failure: DependencyFailure): string =>
  `Missing dependency "${failure.binary}" (${failure.purpose}): ${failure.reason}\nInstall: ${failure.installHint}`;
