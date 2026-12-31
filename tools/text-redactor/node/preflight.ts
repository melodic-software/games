import { accessSync, constants as fsConstants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

import {
  type CapabilityAdvisory,
  type CapabilityMode,
  EXIT_PRECONDITION,
  formatMissingDependency as formatSharedMissingDependency,
  type DependencyCheck as PreflightCheck,
  type DependencySpec as PreflightDependencySpec,
  runPreflight,
} from "@melodic-software/command-runtime/preflight";

import type { BinaryProbePort, ProbeResult, ProcessRunnerPort } from "../core/ports.ts";
import { createSubprocessRunner } from "./process-exec.ts";

export const EXIT_MISSING_DEPENDENCY = EXIT_PRECONDITION;
export type DependencyMode = Extract<
  CapabilityMode,
  "opt_in_fail_fast" | "preferred_graceful_degrade"
>;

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
const PATH_SEP_RE = /[\\/]/;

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

function resolveExecutable(binary: string, pathVar: string): string | undefined {
  if (PATH_SEP_RE.test(binary)) {
    return canExecute(binary) ? binary : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of pathVar.split(delimiter).filter(Boolean)) {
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
      const out = await runner.run({
        command: resolvedPath,
        args,
        timeoutMs: PROBE_TIMEOUT_MS,
        env,
      });
      if (out.missingBinary || out.exitCode !== 0) {
        return {
          found: false,
          resolvedPath,
          detail: out.stderr.trim() || out.stdout.trim() || `exit ${out.exitCode}`,
        };
      }
      const ver = pattern.exec(`${out.stdout}\n${out.stderr}`)?.[1];
      return ver ? { found: true, resolvedPath, version: ver } : { found: true, resolvedPath };
    },
  };
}

function toRuntimeSpec(spec: DependencySpec, probePort: BinaryProbePort): PreflightDependencySpec {
  const base = {
    id: spec.id,
    purpose: spec.purpose,
    installHint: spec.installHint,
    probe: async () => {
      const hit = await probePort.checkVersion(spec.binary, spec.versionArgs);
      return hit.found
        ? { available: true, resolvedPath: hit.resolvedPath ?? spec.binary, version: hit.version }
        : { available: false, detail: hit.detail ?? `missing binary "${spec.binary}"` };
    },
  };
  return spec.mode === "preferred_graceful_degrade"
    ? {
        ...base,
        name: "gitleaks CLI",
        mode: "preferred_graceful_degrade",
        fallback: "vendored gitleaks-rules.json catalog",
        tradeOff: "skips native gitleaks RE2 heuristics and uses compiled JS catalog rules only",
      }
    : { ...base, name: spec.binary, mode: "opt_in_fail_fast", invoked: true };
}

function toToolCheck(spec: DependencySpec, check: PreflightCheck | undefined): DependencyCheck {
  if (check?.status === "available") {
    const resolvedPath = check.resolvedPath ?? spec.binary;
    return check.version
      ? { ok: true, id: spec.id, binary: spec.binary, resolvedPath, version: check.version }
      : { ok: true, id: spec.id, binary: spec.binary, resolvedPath };
  }
  const reason =
    check?.status === "missing"
      ? check.failure.reason
      : check?.status === "degraded"
        ? check.reason
        : `missing binary "${spec.binary}"`;
  return {
    ok: false,
    id: spec.id,
    binary: spec.binary,
    mode: spec.mode,
    exitCode: EXIT_MISSING_DEPENDENCY,
    reason,
    installHint: spec.installHint,
    purpose: spec.purpose,
  };
}

export async function probeDependency(
  spec: DependencySpec,
  probePort: BinaryProbePort = createBinaryProbe(),
): Promise<DependencyCheck> {
  return toToolCheck(spec, (await runPreflight([toRuntimeSpec(spec, probePort)])).checks[0]);
}

export async function probeScannerCapability(
  probePort: BinaryProbePort = createBinaryProbe(),
): Promise<ScannerProbeReport> {
  const outcome = await runPreflight([toRuntimeSpec(GITLEAKS_DEP, probePort)]);
  const check = toToolCheck(GITLEAKS_DEP, outcome.checks[0]);
  return check.ok
    ? { mode: "gitleaks", check }
    : {
        mode: "vendored-catalog",
        check,
        ...(outcome.advisories[0] === undefined ? {} : { advisory: outcome.advisories[0] }),
      };
}

export async function probeOcrDependencies(
  probePort: BinaryProbePort = createBinaryProbe(),
): Promise<OcrProbeReport> {
  const outcome = await runPreflight(OCR_DEPS.map((spec) => toRuntimeSpec(spec, probePort)));
  const checks = OCR_DEPS.map((spec, index) => toToolCheck(spec, outcome.checks[index]));
  const failures = checks.filter((item): item is DependencyFailure => !item.ok);
  return { ok: outcome.ok, checks, failures };
}

export const formatMissingDependency = (failure: DependencyFailure): string =>
  formatSharedMissingDependency({
    id: failure.id,
    name: failure.binary,
    mode: failure.mode === "opt_in_fail_fast" ? "opt_in_fail_fast" : "required_fail_fast",
    purpose: failure.purpose,
    reason: failure.reason,
    installHint: failure.installHint,
    exitCode: failure.exitCode,
  });
