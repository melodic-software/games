import {
  EXIT_PRECONDITION,
  formatMissingDependency,
  formatCapabilityAdvisory as formatPreflightAdvisory,
  runPreflight,
} from "@melodic-software/command-runtime/preflight";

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
import { compareSemver } from "../core/semver.ts";
import {
  buildWorkspaceIsolationAdvisory,
  createNeutralTempDir,
  materializeIsolationSettings,
  type ProbeSandboxContext,
  runStreamProbe,
  runVersionProbe,
} from "./isolation.ts";
import { resolveHarnessBinary, sanitizeEnvWithPath } from "./path-safety.ts";
import { createNodeProcessExec } from "./process-exec.ts";

export {
  assertExistingDirectory,
  isPathInsideWorkspace,
  locateSafeBinary,
  resolveExecutableSuffixes,
  resolveWorkspaceTrustRoot,
  sanitizePath,
} from "./path-safety.ts";
export { compareSemver, EXIT_PRECONDITION, resolveHarnessBinary, sanitizeEnvWithPath };

const WIN32_BATCH_SHIM_RE = /\.(?:cmd|bat)$/i;
const STREAM_FALLBACK_TRADEOFF =
  "Falls back to line-oriented plain-text event output without structured tool metadata.";

const failedCheck = (
  descriptor: HarnessDescriptor,
  reason: string,
): Extract<HarnessCapabilityCheck, { ok: false }> => ({
  ok: false,
  harnessId: descriptor.id,
  binary: descriptor.binary,
  mode: "required_fail_fast",
  exitCode: EXIT_PRECONDITION,
  reason,
  installHint: descriptor.installHint,
  advisories: [],
});

type StreamCapabilityResult =
  | { readonly aborted: true }
  | {
      readonly aborted: false;
      readonly streamFormat: StreamFormat;
      readonly advisories: readonly CapabilityAdvisory[];
    };

async function probeStreamCapability(ctx: ProbeSandboxContext): Promise<StreamCapabilityResult> {
  const { descriptor } = ctx;
  if (descriptor.streamFormat !== "jsonl" || descriptor.streamArgs.length === 0) {
    return { aborted: false, streamFormat: "text", advisories: [] };
  }
  let aborted = false;
  const expectedToken = descriptor.streamProbeToken ?? descriptor.streamArgs[0] ?? "";
  const outcome = await runPreflight([
    {
      id: `${descriptor.id}-stream`,
      name: `${descriptor.binary} ${descriptor.streamArgs.join(" ")}`,
      purpose: "structured JSONL event stream",
      mode: "preferred_graceful_degrade",
      fallback: "text",
      tradeOff: STREAM_FALLBACK_TRADEOFF,
      installHint: descriptor.installHint,
      probe: () =>
        runStreamProbe(ctx, expectedToken, () => {
          aborted = true;
        }),
    },
  ]);
  if (aborted) {
    return { aborted: true };
  }
  return {
    aborted: false,
    streamFormat: outcome.advisories.length === 0 ? "jsonl" : "text",
    advisories: outcome.advisories,
  };
}

function prepareProbe(
  descriptor: HarnessDescriptor,
  options: ProbeOptions,
):
  | {
      readonly ok: true;
      readonly resolvedPath: string;
      readonly baseEnv: Readonly<Record<string, string | undefined>>;
    }
  | { readonly ok: false; readonly failure: Extract<HarnessCapabilityCheck, { ok: false }> } {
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
    const { env: baseEnv } = buildSanitizedChildEnv(safeEnv, {
      meteredVars: descriptor.meteredApiEnvVars,
      subscriptionVars: [],
      allowMeteredApi: false,
    });
    return { ok: true, resolvedPath: resolved.resolvedPath, baseEnv };
  } catch (error) {
    if (error instanceof PreconditionError) {
      return { ok: false, failure: failedCheck(descriptor, error.message) };
    }
    throw error;
  }
}

async function runProbesInSandbox(ctx: ProbeSandboxContext): Promise<HarnessCapabilityCheck> {
  const { descriptor, resolvedPath } = ctx;
  const versionOutcome = await runPreflight([
    {
      id: descriptor.id,
      name: descriptor.id,
      purpose: `${descriptor.displayName} CLI harness`,
      mode: "required_fail_fast",
      installHint: descriptor.installHint,
      probe: () => runVersionProbe(ctx),
    },
  ]);
  const versionCheck = versionOutcome.checks[0];
  if (!versionOutcome.ok || versionCheck?.status !== "available") {
    return failedCheck(descriptor, versionOutcome.missing[0]?.reason ?? "unavailable");
  }
  const stream = await probeStreamCapability(ctx);
  if (stream.aborted) {
    return failedCheck(descriptor, "interrupted");
  }
  const isolationAdvisory = buildWorkspaceIsolationAdvisory(descriptor);
  return {
    ok: true,
    harnessId: descriptor.id,
    binary: descriptor.binary,
    mode: "required_fail_fast",
    resolvedPath,
    ...(versionCheck.version === undefined ? {} : { version: versionCheck.version }),
    streamFormat: stream.streamFormat,
    advisories: isolationAdvisory ? [...stream.advisories, isolationAdvisory] : stream.advisories,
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
  const neutralDir = await createNeutralTempDir("headless-agent-probe-");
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

export const createNodeCapabilityProbe = (
  exec: ProcessExecPort = createNodeProcessExec(),
): CapabilityProbePort => ({
  probeHarness: (descriptor, options) => probeHarnessCapability(descriptor, options, exec),
});

export const formatMissingHarness = (
  check: Extract<HarnessCapabilityCheck, { ok: false }>,
): string =>
  formatMissingDependency({
    id: check.harnessId,
    name: check.harnessId,
    mode: check.mode,
    purpose: check.binary,
    reason: check.reason,
    installHint: check.installHint,
    exitCode: check.exitCode,
  });

export const formatCapabilityAdvisory = (advisory: CapabilityAdvisory): string =>
  advisory.code === "workspace_isolation_unverified"
    ? `advisory [${advisory.code}]: ${advisory.reason}. ${advisory.tradeOff}`
    : formatPreflightAdvisory(advisory);
