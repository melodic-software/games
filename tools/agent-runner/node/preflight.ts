import { buildSanitizedChildEnv, PreconditionError } from "../core/invocation.ts";
import type {
  CapabilityAdvisory,
  CapabilityProbePort,
  HarnessCapabilityCheck,
  HarnessDescriptor,
  ProbeOptions,
  ProcessExecPort,
  StreamFormat,
} from "../core/ports.ts";
import { compareSemver, extractUniqueSemver, type SemverExtraction } from "../core/semver.ts";
import { createNeutralTempDir, materializeIsolationSettings } from "./isolation.ts";
import {
  assertExistingDirectory,
  isPathInsideWorkspace,
  locateSafeBinary,
  resolveExecutableSuffixes,
  resolveHarnessBinary,
  resolveWorkspaceTrustRoot,
  sanitizeEnvWithPath,
  sanitizePath,
} from "./path-safety.ts";
import { createNodeProcessExec } from "./process-exec.ts";

export {
  assertExistingDirectory,
  compareSemver,
  isPathInsideWorkspace,
  locateSafeBinary,
  resolveExecutableSuffixes,
  resolveHarnessBinary,
  resolveWorkspaceTrustRoot,
  sanitizeEnvWithPath,
  sanitizePath,
};

export const EXIT_PRECONDITION = 2;

const PROBE_TIMEOUT_MS = 8_000;
const WIN32_BATCH_SHIM_RE = /\.(?:cmd|bat)$/i;

interface ProbeSandboxContext {
  readonly descriptor: HarnessDescriptor;
  readonly resolvedPath: string;
  readonly exec: ProcessExecPort;
  readonly probeEnv: Readonly<Record<string, string | undefined>>;
  readonly probeCwd: string;
}

type StreamProbeOutcome =
  | { readonly aborted: true }
  | {
      readonly aborted: false;
      readonly streamFormat: StreamFormat;
      readonly advisories: readonly CapabilityAdvisory[];
    };

async function probeStreamCapability(ctx: ProbeSandboxContext): Promise<StreamProbeOutcome> {
  const { descriptor, resolvedPath, exec, probeEnv, probeCwd } = ctx;
  if (descriptor.streamFormat !== "jsonl" || descriptor.streamArgs.length === 0) {
    return { aborted: false, streamFormat: "text", advisories: [] };
  }
  const probeArgs = descriptor.streamProbeArgs ?? ["--help"];
  const expectedToken = descriptor.streamProbeToken ?? descriptor.streamArgs[0] ?? "";
  const result = await exec.run({
    command: resolvedPath,
    args: probeArgs,
    cwd: probeCwd,
    timeoutMs: PROBE_TIMEOUT_MS,
    env: probeEnv,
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
  extracted: SemverExtraction,
): string | undefined {
  if (descriptor.minVersion === undefined) {
    return undefined;
  }
  if (extracted.kind === "missing") {
    return `unable to parse ${descriptor.binary} version from stdout; requires >= ${descriptor.minVersion} for safe headless isolation`;
  }
  if (extracted.kind === "ambiguous") {
    return `ambiguous ${descriptor.binary} version output (${extracted.tokens.join(", ")}); requires >= ${descriptor.minVersion} for safe headless isolation`;
  }
  if (extracted.parsed.prerelease !== undefined) {
    return `${descriptor.binary} prerelease version ${extracted.parsed.raw} is not permitted; requires stable release >= ${descriptor.minVersion} for safe headless isolation`;
  }
  if (compareSemver(extracted.parsed.raw, descriptor.minVersion) < 0) {
    return `${descriptor.binary} version ${extracted.parsed.raw} is below minimum required ${descriptor.minVersion} for safe headless isolation`;
  }
  return undefined;
}

function buildWorkspaceIsolationAdvisory(
  descriptor: HarnessDescriptor,
): CapabilityAdvisory | undefined {
  if (!descriptor.workspaceIsolationUnverified) {
    return undefined;
  }
  return {
    code: "workspace_isolation_unverified",
    preferred: `${descriptor.binary} workspace MCP/hook isolation`,
    fallback: `sandboxed print mode (${descriptor.headlessArgs.join(" ")})`,
    reason: `harness "${descriptor.id}" lacks verified CLI flags to disable workspace MCP servers or hooks`,
    tradeOff:
      "Untrusted workspace customizations may still load; use codex, claude, or gemini for stricter workspace isolation.",
    installHint: descriptor.installHint,
  };
}

type PreparedProbe =
  | {
      readonly ok: true;
      readonly resolvedPath: string;
      readonly baseEnv: Readonly<Record<string, string | undefined>>;
    }
  | { readonly ok: false; readonly failure: Extract<HarnessCapabilityCheck, { ok: false }> };

function prepareProbe(descriptor: HarnessDescriptor, options: ProbeOptions): PreparedProbe {
  const resolved = resolveHarnessBinary(descriptor, options);
  if (!resolved.ok) {
    return { ok: false, failure: failedCheck(descriptor, resolved.reason) };
  }
  if (process.platform === "win32" && WIN32_BATCH_SHIM_RE.test(resolved.resolvedPath)) {
    return {
      ok: false,
      failure: failedCheck(
        descriptor,
        `Windows batch shim "${resolved.resolvedPath}" cannot be executed safely with shell: false; use a native .exe binary`,
      ),
    };
  }
  try {
    const safeEnv = sanitizeEnvWithPath(options.env, options.workspaceDir);
    const baseEnv = buildSanitizedChildEnv(safeEnv, {
      meteredVars: descriptor.meteredApiEnvVars,
      subscriptionVars: [],
      allowMeteredApi: false,
    }).env;
    return { ok: true, resolvedPath: resolved.resolvedPath, baseEnv };
  } catch (error) {
    if (error instanceof PreconditionError) {
      return { ok: false, failure: failedCheck(descriptor, error.message) };
    }
    throw error;
  }
}

async function runProbesInSandbox(ctx: ProbeSandboxContext): Promise<HarnessCapabilityCheck> {
  const { descriptor, resolvedPath, exec, probeEnv, probeCwd } = ctx;
  const versionRun = await exec.run({
    command: resolvedPath,
    args: descriptor.versionArgs,
    cwd: probeCwd,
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
  const extracted = extractUniqueSemver(versionRun.stdout);
  const minVersionError = checkMinimumVersion(descriptor, extracted);
  if (minVersionError !== undefined) {
    return failedCheck(descriptor, minVersionError);
  }
  const stream = await probeStreamCapability(ctx);
  if (stream.aborted) {
    return failedCheck(descriptor, "interrupted");
  }
  const isolationAdvisory = buildWorkspaceIsolationAdvisory(descriptor);
  const advisories =
    isolationAdvisory === undefined ? stream.advisories : [...stream.advisories, isolationAdvisory];
  const version = extracted.kind === "ok" ? extracted.parsed.raw : undefined;
  return {
    ok: true,
    harnessId: descriptor.id,
    binary: descriptor.binary,
    mode: "required_fail_fast",
    resolvedPath,
    ...(version === undefined ? {} : { version }),
    streamFormat: stream.streamFormat,
    advisories,
  };
}

export async function probeHarnessCapability(
  descriptor: HarnessDescriptor,
  options: ProbeOptions,
  exec: ProcessExecPort = createNodeProcessExec(),
): Promise<HarnessCapabilityCheck> {
  const prepared = prepareProbe(descriptor, options);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const neutralDir = await createNeutralTempDir("agent-runner-probe-");
  const isolation = await materializeIsolationSettings(descriptor);
  try {
    return await runProbesInSandbox({
      descriptor,
      resolvedPath: prepared.resolvedPath,
      exec,
      probeEnv: { ...prepared.baseEnv, ...isolation.envOverlay },
      probeCwd: neutralDir.dir,
    });
  } finally {
    await isolation.cleanup();
    await neutralDir.cleanup();
  }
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
  advisory.code === "workspace_isolation_unverified"
    ? `advisory [${advisory.code}]: ${advisory.reason}. ${advisory.tradeOff}`
    : `advisory [${advisory.code}]: ${advisory.preferred} unavailable (${advisory.reason}); using ${advisory.fallback}. ${advisory.installHint}`;
