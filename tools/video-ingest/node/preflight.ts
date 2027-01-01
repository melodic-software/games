import {
  type CapabilityAdvisory,
  type CapabilityMode,
  EXIT_PRECONDITION,
  formatMissingDependency,
  type DependencySpec as PreflightDependencySpec,
  type ProbeResult,
  runPreflight,
} from "@melodic-software/command-runtime/preflight";

import type { BinaryProbePort, BinaryProbeResult } from "../core/ports.ts";
import { compareVersions, createNodeBinaryProbe } from "./binary-probe.ts";

export { compareVersions, createNodeBinaryProbe };
export const EXIT_MISSING_DEPENDENCY = EXIT_PRECONDITION;
export type DependencyMode = CapabilityMode;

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

async function probeBinary(spec: DependencySpec, probePort: BinaryProbePort): Promise<ProbeResult> {
  const res = spec.customProbe
    ? await spec.customProbe(probePort)
    : await probePort.runVersionCheck(
        spec.binary,
        spec.versionArgs ?? ["--version"],
        spec.versionPattern,
      );
  if (!res.found) {
    return { available: false, detail: res.detail ?? `missing binary "${spec.binary}"` };
  }
  if (spec.minVersion !== undefined) {
    if (res.version === undefined) {
      return {
        available: false,
        detail: `could not determine version for "${spec.binary}" (minimum ${spec.minVersion})`,
      };
    }
    if (compareVersions(res.version, spec.minVersion) < 0) {
      return {
        available: false,
        detail: `"${spec.binary}" version ${res.version} is below minimum ${spec.minVersion}`,
      };
    }
  }
  return {
    available: true,
    resolvedPath: res.resolvedPath ?? spec.binary,
    ...(res.version === undefined ? {} : { version: res.version }),
  };
}

export async function checkDependency(
  spec: DependencySpec,
  probePort: BinaryProbePort = createNodeBinaryProbe(),
): Promise<DependencyCheck> {
  const base = {
    id: spec.id,
    name: spec.binary,
    purpose: spec.purpose,
    installHint: spec.installHint,
    probe: () => probeBinary(spec, probePort),
  };
  const runtimeSpec: PreflightDependencySpec =
    spec.mode === "opt_in_fail_fast"
      ? { ...base, mode: "opt_in_fail_fast", invoked: true }
      : spec.mode === "preferred_graceful_degrade"
        ? {
            ...base,
            mode: "preferred_graceful_degrade",
            fallback: "fallback",
            tradeOff: "degraded",
          }
        : { ...base, mode: "required_fail_fast" };
  const check = (await runPreflight([runtimeSpec])).checks[0];
  if (check?.status === "available") {
    const resolvedPath = check.resolvedPath ?? spec.binary;
    return check.version === undefined
      ? { ok: true, id: spec.id, binary: spec.binary, resolvedPath }
      : { ok: true, id: spec.id, binary: spec.binary, resolvedPath, version: check.version };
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
  formatMissingDependency({
    id: check.id,
    name: check.binary,
    mode: check.mode === "opt_in_fail_fast" ? "opt_in_fail_fast" : "required_fail_fast",
    purpose: check.purpose,
    reason: check.reason,
    installHint: check.installHint,
    exitCode: check.exitCode,
  });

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
