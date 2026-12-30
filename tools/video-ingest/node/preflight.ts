import { accessSync, constants as fsConstants } from "node:fs";
import { delimiter, join } from "node:path";

import type { CapabilityAdvisory } from "../core/envelope.ts";
import type { BinaryProbePort, BinaryProbeResult, ProcessRunnerPort } from "../core/ports.ts";
import { createProcessRunner } from "./process-runner.ts";

export const EXIT_MISSING_DEPENDENCY = 2;
export type DependencyMode =
  "required_fail_fast" | "opt_in_fail_fast" | "preferred_graceful_degrade";

export interface DependencySpec {
  readonly id: string;
  readonly binary: string;
  readonly mode: DependencyMode;
  readonly minVersion?: string;
  readonly versionArgs?: readonly string[];
  readonly versionPattern?: RegExp;
  readonly installHint: string;
  readonly purpose: string;
  readonly customProbe?: (probePort: BinaryProbePort) => Promise<BinaryProbeResult>;
}
export type DependencyFailure = {
  readonly ok: false;
  readonly id: string;
  readonly binary: string;
  readonly mode: DependencyMode;
  readonly exitCode: typeof EXIT_MISSING_DEPENDENCY;
  readonly reason: string;
  readonly installHint: string;
  readonly purpose: string;
};
export type DependencyCheck =
  | {
      readonly ok: true;
      readonly id: string;
      readonly binary: string;
      readonly resolvedPath: string;
      readonly version?: string;
    }
  | DependencyFailure;
export interface CapabilityCandidate<Value> {
  readonly id: string;
  readonly label: string;
  readonly spec: DependencySpec;
  readonly tradeOffIfSkipped: string;
  readonly value: Value;
}
export type CapabilityNegotiation<Value> =
  | {
      readonly ok: true;
      readonly chosen: CapabilityCandidate<Value>;
      readonly advisory?: CapabilityAdvisory;
      readonly checks: readonly DependencyCheck[];
    }
  | {
      readonly ok: false;
      readonly exitCode: typeof EXIT_MISSING_DEPENDENCY;
      readonly checks: readonly DependencyCheck[];
      readonly message: string;
    };

const VERSION_RE = /(\d+(?:\.\d+)+)/;
const PROBE_TIMEOUT_MS = 10_000;

export function compareVersions(actual: string, minimum: string): number {
  const left = actual.split(".").map((p) => Number.parseInt(p, 10) || 0);
  const right = minimum.split(".").map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const [a, b] = [left[i] ?? 0, right[i] ?? 0];
    if (a !== b) {
      return a > b ? 1 : -1;
    }
  }
  return 0;
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findBinaryInDir(
  dir: string,
  binary: string,
  suffixes: readonly string[],
): string | undefined {
  for (const suffix of suffixes) {
    const candidate = join(dir, `${binary}${suffix}`);
    if (isExecutable(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function locateOnPath(binary: string, pathEnv: string): string | undefined {
  if (binary.includes("/") || binary.includes("\\")) {
    return isExecutable(binary) ? binary : undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const dir of pathEnv.split(delimiter).filter(Boolean)) {
    const hit = findBinaryInDir(dir, binary, suffixes);
    if (hit !== undefined) {
      return hit;
    }
  }
  return undefined;
}

export function createNodeBinaryProbe(
  runner: ProcessRunnerPort = createProcessRunner(),
  env: NodeJS.ProcessEnv = process.env,
): BinaryProbePort {
  const locate = async (binary: string): Promise<string | undefined> =>
    locateOnPath(binary, env.PATH ?? "");
  const runVersionCheck = async (
    binary: string,
    args: readonly string[],
    pattern = VERSION_RE,
  ): Promise<BinaryProbeResult> => {
    const resolvedPath = await locate(binary);
    if (!resolvedPath) {
      return { found: false, detail: `${binary} not found on PATH` };
    }
    const out = await runner.run({ command: resolvedPath, args, timeoutMs: PROBE_TIMEOUT_MS });
    if (out.missingBinary || out.exitCode !== 0) {
      return {
        found: false,
        resolvedPath,
        detail: out.stderr.trim() || out.stdout.trim() || `exit ${out.exitCode}`,
      };
    }
    const match = pattern.exec(`${out.stdout}\n${out.stderr}`);
    const version = match?.[1] ?? match?.[0];
    return version === undefined
      ? { found: true, resolvedPath }
      : { found: true, resolvedPath, version };
  };
  return { locate, runVersionCheck };
}

const failCheck = (spec: DependencySpec, reason: string): DependencyFailure => ({
  ok: false,
  id: spec.id,
  binary: spec.binary,
  mode: spec.mode,
  exitCode: EXIT_MISSING_DEPENDENCY,
  reason,
  installHint: spec.installHint,
  purpose: spec.purpose,
});

export async function checkDependency(
  spec: DependencySpec,
  probePort: BinaryProbePort = createNodeBinaryProbe(),
): Promise<DependencyCheck> {
  const res = spec.customProbe
    ? await spec.customProbe(probePort)
    : await probePort.runVersionCheck(
        spec.binary,
        spec.versionArgs ?? ["--version"],
        spec.versionPattern,
      );
  if (!res.found) {
    return failCheck(spec, res.detail ?? `missing binary "${spec.binary}"`);
  }
  if (spec.minVersion !== undefined) {
    if (res.version === undefined) {
      return failCheck(
        spec,
        `could not determine version for "${spec.binary}" (minimum ${spec.minVersion})`,
      );
    }
    if (compareVersions(res.version, spec.minVersion) < 0) {
      return failCheck(
        spec,
        `"${spec.binary}" version ${res.version} is below minimum ${spec.minVersion}`,
      );
    }
  }
  const resolvedPath = res.resolvedPath ?? spec.binary;
  return res.version === undefined
    ? { ok: true, id: spec.id, binary: spec.binary, resolvedPath }
    : { ok: true, id: spec.id, binary: spec.binary, resolvedPath, version: res.version };
}

export async function negotiateCapability<Value>(
  candidates: readonly CapabilityCandidate<Value>[],
  probePort: BinaryProbePort = createNodeBinaryProbe(),
): Promise<CapabilityNegotiation<Value>> {
  const checks: DependencyCheck[] = [];
  let missed:
    | { readonly candidate: CapabilityCandidate<Value>; readonly check: DependencyFailure }
    | undefined;
  for (const candidate of candidates) {
    const check = await checkDependency(candidate.spec, probePort);
    checks.push(check);
    if (check.ok) {
      return missed === undefined
        ? { ok: true, chosen: candidate, checks }
        : {
            ok: true,
            chosen: candidate,
            checks,
            advisory: {
              code: "preferred_unavailable",
              preferred: missed.candidate.label,
              fallback: candidate.label,
              tradeOff: missed.candidate.tradeOffIfSkipped,
              installHint: missed.candidate.spec.installHint,
              reason: missed.check.reason,
            },
          };
    }
    missed ??= { candidate, check };
  }
  const hints = candidates.map((c) => `  - ${c.label}: ${c.spec.installHint}`).join("\n");
  return {
    ok: false,
    exitCode: EXIT_MISSING_DEPENDENCY,
    checks,
    message: `No capability candidate is available.\n${hints}`,
  };
}

export const formatDependencyFailure = (check: DependencyFailure): string =>
  `Missing dependency "${check.binary}" (${check.purpose}): ${check.reason}\nInstall: ${check.installHint}`;

export const REQUIRED_MEDIA_DEPS: readonly DependencySpec[] = [
  {
    id: "yt-dlp",
    binary: "yt-dlp",
    mode: "required_fail_fast",
    versionArgs: ["--version"],
    installHint: "pip install yt-dlp  (or brew install yt-dlp)",
    purpose: "media metadata probing and download",
  },
  {
    id: "ffmpeg",
    binary: "ffmpeg",
    mode: "required_fail_fast",
    versionArgs: ["-version"],
    installHint: "apt install ffmpeg  (or brew install ffmpeg)",
    purpose: "audio decoding and video frame extraction",
  },
  {
    id: "ffprobe",
    binary: "ffprobe",
    mode: "required_fail_fast",
    versionArgs: ["-version"],
    installHint: "apt install ffmpeg  (or brew install ffmpeg)",
    purpose: "media duration inspection",
  },
];
export const IMAGEMAGICK_DEP: DependencySpec = {
  id: "magick",
  binary: "magick",
  mode: "opt_in_fail_fast",
  versionArgs: ["-version"],
  installHint: "apt install imagemagick  (or brew install imagemagick)",
  purpose: "contact sheet montage composition",
};
