import { isAbsolute, resolve } from "node:path";

import { buildSanitizedChildEnv, hasControlChar } from "../core/invocation.ts";
import type {
  CapabilityAdvisory,
  CapabilityProbePort,
  HarnessCapabilityCheck,
  HarnessDescriptor,
  ProbeOptions,
  ProcessExecPort,
  StreamFormat,
} from "../core/ports.ts";
import {
  assertExistingDirectory,
  isPathInsideWorkspace,
  isRegularExecutable,
  locateSafeBinary,
  resolveExecutableSuffixes,
  resolveWorkspaceTrustRoot,
  sanitizeEnvWithPath,
  sanitizePath,
} from "./path-safety.ts";
import { createNodeProcessExec } from "./process-exec.ts";

export {
  assertExistingDirectory,
  isPathInsideWorkspace,
  locateSafeBinary,
  resolveExecutableSuffixes,
  resolveWorkspaceTrustRoot,
  sanitizeEnvWithPath,
  sanitizePath,
};

export const EXIT_PRECONDITION = 2;

const PROBE_TIMEOUT_MS = 8_000;
const VERSION_RE = /(\d+(?:\.\d+)+)/;
const WIN32_BATCH_SHIM_RE = /\.(?:cmd|bat)$/i;

type BinaryResolution =
  | { readonly ok: true; readonly resolvedPath: string }
  | { readonly ok: false; readonly reason: string };

export function compareSemver(actual: string, minimum: string): number {
  const aParts = actual.split(".").map((part) => Number(part));
  const bParts = minimum.split(".").map((part) => Number(part));
  const len = Math.max(aParts.length, bParts.length, 3);
  for (let i = 0; i < len; i += 1) {
    const a = aParts[i] ?? 0;
    const b = bParts[i] ?? 0;
    if (a !== b) {
      return a < b ? -1 : 1;
    }
  }
  return 0;
}

export function resolveHarnessBinary(
  descriptor: HarnessDescriptor,
  options: ProbeOptions,
): BinaryResolution {
  if (options.binaryOverride !== undefined) {
    const raw = options.binaryOverride;
    if (raw.trim().length === 0 || hasControlChar(raw)) {
      return { ok: false, reason: "binary override path is invalid" };
    }
    if (!options.binaryFromCli && !isAbsolute(raw)) {
      return {
        ok: false,
        reason: "trusted binary override must be an absolute path",
      };
    }
    const resolved = resolve(raw);
    if (!isRegularExecutable(resolved)) {
      return {
        ok: false,
        reason: `binary override "${raw}" is not an executable regular file`,
      };
    }
    if (
      !options.binaryFromCli &&
      options.workspaceDir !== undefined &&
      isPathInsideWorkspace(options.workspaceDir, resolved)
    ) {
      return {
        ok: false,
        reason: `binary override "${raw}" resides inside untrusted workspace; pass --binary explicitly to allow`,
      };
    }
    return { ok: true, resolvedPath: resolved };
  }
  const pathEnv = options.env.PATH ?? options.env.Path ?? "";
  const pathExt = options.env.PATHEXT ?? options.env.PathExt;
  const located = locateSafeBinary(descriptor.binary, pathEnv, options.workspaceDir, { pathExt });
  if (located === undefined) {
    return {
      ok: false,
      reason: `${descriptor.binary} not found on safe absolute PATH`,
    };
  }
  return { ok: true, resolvedPath: located };
}

type StreamProbeOutcome =
  | { readonly aborted: true }
  | {
      readonly aborted: false;
      readonly streamFormat: StreamFormat;
      readonly advisories: readonly CapabilityAdvisory[];
    };

async function probeStreamCapability(
  descriptor: HarnessDescriptor,
  resolvedPath: string,
  exec: ProcessExecPort,
  env: Readonly<Record<string, string | undefined>>,
): Promise<StreamProbeOutcome> {
  if (descriptor.streamFormat !== "jsonl" || descriptor.streamArgs.length === 0) {
    return { aborted: false, streamFormat: "text", advisories: [] };
  }
  const probeArgs = descriptor.streamProbeArgs ?? ["--help"];
  const expectedToken = descriptor.streamProbeToken ?? descriptor.streamArgs[0] ?? "";
  const result = await exec.run({
    command: resolvedPath,
    args: probeArgs,
    timeoutMs: PROBE_TIMEOUT_MS,
    env,
  });
  if (result.aborted) {
    return { aborted: true };
  }
  const combined = `${result.stdout}\n${result.stderr}`;
  if (
    !result.missingBinary &&
    !result.timedOut &&
    result.exitCode === 0 &&
    combined.includes(expectedToken)
  ) {
    return { aborted: false, streamFormat: "jsonl", advisories: [] };
  }
  const detail = result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode ?? 1}`;
  const reason = result.timedOut
    ? `stream capability probe timed out after ${PROBE_TIMEOUT_MS}ms`
    : `native JSONL stream flag "${expectedToken}" unavailable (${detail.slice(0, 120)})`;
  const advisory: CapabilityAdvisory = {
    code: "preferred_unavailable",
    preferred: `${descriptor.binary} ${descriptor.streamArgs.join(" ")}`,
    fallback: "text",
    reason,
    tradeOff:
      "Falls back to line-oriented plain-text event output without structured tool metadata.",
    installHint: descriptor.installHint,
  };
  return { aborted: false, streamFormat: "text", advisories: [advisory] };
}

function failedCheck(
  descriptor: HarnessDescriptor,
  reason: string,
): Extract<HarnessCapabilityCheck, { ok: false }> {
  return {
    ok: false,
    harnessId: descriptor.id,
    binary: descriptor.binary,
    mode: "required_fail_fast",
    exitCode: EXIT_PRECONDITION,
    reason,
    installHint: descriptor.installHint,
    advisories: [],
  };
}

function checkMinimumVersion(
  descriptor: HarnessDescriptor,
  version: string | undefined,
): string | undefined {
  if (descriptor.minVersion === undefined) {
    return undefined;
  }
  if (version === undefined) {
    return `unable to parse ${descriptor.binary} version; requires >= ${descriptor.minVersion} for safe headless isolation`;
  }
  if (compareSemver(version, descriptor.minVersion) < 0) {
    return `${descriptor.binary} version ${version} is below minimum required ${descriptor.minVersion} for safe headless isolation`;
  }
  return undefined;
}

export async function probeHarnessCapability(
  descriptor: HarnessDescriptor,
  options: ProbeOptions,
  exec: ProcessExecPort = createNodeProcessExec(),
): Promise<HarnessCapabilityCheck> {
  const resolved = resolveHarnessBinary(descriptor, options);
  if (!resolved.ok) {
    return failedCheck(descriptor, resolved.reason);
  }
  if (process.platform === "win32" && WIN32_BATCH_SHIM_RE.test(resolved.resolvedPath)) {
    return failedCheck(
      descriptor,
      `Windows batch shim "${resolved.resolvedPath}" cannot be executed safely with shell: false; use a native .exe binary`,
    );
  }
  const probeEnv = buildSanitizedChildEnv(sanitizeEnvWithPath(options.env, options.workspaceDir), {
    meteredVars: descriptor.meteredApiEnvVars,
    subscriptionVars: [],
    allowMeteredApi: false,
  }).env;
  const versionRun = await exec.run({
    command: resolved.resolvedPath,
    args: descriptor.versionArgs,
    timeoutMs: PROBE_TIMEOUT_MS,
    env: probeEnv,
  });
  if (versionRun.aborted) {
    return failedCheck(descriptor, "interrupted");
  }
  if (versionRun.timedOut) {
    return failedCheck(descriptor, `version probe timed out after ${PROBE_TIMEOUT_MS}ms`);
  }
  if (versionRun.missingBinary || versionRun.exitCode !== 0) {
    const detail =
      versionRun.stderr.trim() || versionRun.stdout.trim() || `exit ${versionRun.exitCode}`;
    return failedCheck(descriptor, detail);
  }
  const version = VERSION_RE.exec(`${versionRun.stdout}\n${versionRun.stderr}`)?.[1];
  const minVersionError = checkMinimumVersion(descriptor, version);
  if (minVersionError !== undefined) {
    return failedCheck(descriptor, minVersionError);
  }
  const stream = await probeStreamCapability(descriptor, resolved.resolvedPath, exec, probeEnv);
  if (stream.aborted) {
    return failedCheck(descriptor, "interrupted");
  }
  return {
    ok: true,
    harnessId: descriptor.id,
    binary: descriptor.binary,
    mode: "required_fail_fast",
    resolvedPath: resolved.resolvedPath,
    ...(version === undefined ? {} : { version }),
    streamFormat: stream.streamFormat,
    advisories: stream.advisories,
  };
}

export function createNodeCapabilityProbe(
  exec: ProcessExecPort = createNodeProcessExec(),
): CapabilityProbePort {
  return {
    probeHarness: (descriptor, options) => probeHarnessCapability(descriptor, options, exec),
  };
}

export const formatMissingHarness = (
  check: Extract<HarnessCapabilityCheck, { ok: false }>,
): string =>
  `Missing required harness "${check.harnessId}" (${check.binary}): ${check.reason}\n${check.installHint}`;

export const formatCapabilityAdvisory = (advisory: CapabilityAdvisory): string =>
  `advisory [${advisory.code}]: ${advisory.preferred} unavailable (${advisory.reason}); using ${advisory.fallback}. ${advisory.installHint}`;
