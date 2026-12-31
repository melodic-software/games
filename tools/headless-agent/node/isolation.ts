import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProbeResult } from "@melodic-software/command-runtime/preflight";

import type { CapabilityAdvisory, HarnessDescriptor, ProcessExecPort } from "../core/ports.ts";
import { compareSemver, extractUniqueSemver, type SemverExtraction } from "../core/semver.ts";

const PROBE_TIMEOUT_MS = 8_000;

export interface MaterializedIsolation {
  readonly envOverlay: Readonly<Record<string, string>>;
  readonly cleanup: () => Promise<void>;
}

export interface NeutralTempDir {
  readonly dir: string;
  readonly cleanup: () => Promise<void>;
}

export interface ProbeSandboxContext {
  readonly descriptor: HarnessDescriptor;
  readonly resolvedPath: string;
  readonly exec: ProcessExecPort;
  readonly probeEnv: Readonly<Record<string, string | undefined>>;
  readonly probeCwd: string;
}

export function checkMinimumVersion(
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
  return compareSemver(extracted.parsed.raw, descriptor.minVersion) < 0
    ? `${descriptor.binary} version ${extracted.parsed.raw} is below minimum required ${descriptor.minVersion} for safe headless isolation`
    : undefined;
}

export const buildWorkspaceIsolationAdvisory = (
  descriptor: HarnessDescriptor,
): CapabilityAdvisory | undefined =>
  descriptor.workspaceIsolationUnverified
    ? {
        code: "workspace_isolation_unverified",
        preferred: `${descriptor.binary} workspace MCP/hook isolation`,
        fallback: `sandboxed print mode (${descriptor.headlessArgs.join(" ")})`,
        reason: `harness "${descriptor.id}" lacks verified CLI flags to disable workspace MCP servers or hooks`,
        tradeOff:
          "Untrusted workspace customizations may still load; use codex, claude, or gemini for stricter workspace isolation.",
        installHint: descriptor.installHint,
      }
    : undefined;

export async function runVersionProbe(ctx: ProbeSandboxContext): Promise<ProbeResult> {
  const { descriptor, resolvedPath, exec, probeEnv, probeCwd } = ctx;
  const run = await exec.run({
    command: resolvedPath,
    args: descriptor.versionArgs,
    cwd: probeCwd,
    timeoutMs: PROBE_TIMEOUT_MS,
    env: probeEnv,
  });
  if (run.aborted) {
    return { available: false, detail: "interrupted" };
  }
  if (run.timedOut) {
    return { available: false, detail: `version probe timed out after ${PROBE_TIMEOUT_MS}ms` };
  }
  if (run.missingBinary || run.exitCode !== 0) {
    return {
      available: false,
      detail: run.stderr.trim() || run.stdout.trim() || `exit ${run.exitCode}`,
    };
  }
  const extracted = extractUniqueSemver(run.stdout);
  const minErr = checkMinimumVersion(descriptor, extracted);
  if (minErr !== undefined) {
    return { available: false, detail: minErr };
  }
  return {
    available: true,
    resolvedPath,
    ...(extracted.kind === "ok" ? { version: extracted.parsed.raw } : {}),
  };
}

export async function runStreamProbe(
  ctx: ProbeSandboxContext,
  expectedToken: string,
  onAbort: () => void,
): Promise<ProbeResult> {
  const { descriptor, resolvedPath, exec, probeEnv, probeCwd } = ctx;
  const res = await exec.run({
    command: resolvedPath,
    args: descriptor.streamProbeArgs ?? ["--help"],
    cwd: probeCwd,
    timeoutMs: PROBE_TIMEOUT_MS,
    env: probeEnv,
  });
  if (res.aborted) {
    onAbort();
    return { available: false, detail: "interrupted" };
  }
  const ok =
    !res.missingBinary &&
    !res.timedOut &&
    res.exitCode === 0 &&
    `${res.stdout}\n${res.stderr}`.includes(expectedToken);
  if (ok) {
    return { available: true };
  }
  const detail = res.stderr.trim() || res.stdout.trim() || `exit ${res.exitCode ?? 1}`;
  return {
    available: false,
    detail: res.timedOut
      ? `stream capability probe timed out after ${PROBE_TIMEOUT_MS}ms`
      : `native JSONL stream flag "${expectedToken}" unavailable (${detail.slice(0, 120)})`,
  };
}

export async function createNeutralTempDir(
  prefix = "headless-agent-probe-",
): Promise<NeutralTempDir> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  await chmod(dir, 0o700);
  return {
    dir,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function materializeIsolationSettings(
  descriptor: HarnessDescriptor,
): Promise<MaterializedIsolation> {
  const iso = descriptor.isolationSettingsFile;
  if (iso === undefined) {
    return { envOverlay: {}, cleanup: async () => {} };
  }
  const temp = await createNeutralTempDir("headless-agent-iso-");
  const filePath = join(temp.dir, "settings.json");
  try {
    await writeFile(filePath, `${JSON.stringify(iso.content, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch (error) {
    await temp.cleanup();
    throw error;
  }
  return {
    envOverlay: { [iso.envVar]: filePath },
    cleanup: temp.cleanup,
  };
}
