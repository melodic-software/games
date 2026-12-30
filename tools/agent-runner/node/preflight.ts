import { accessSync, constants as fsConstants, realpathSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";

import { hasControlChar } from "../core/invocation.ts";
import type {
  CapabilityAdvisory,
  CapabilityProbePort,
  ProbeOptions,
  ProcessExecPort,
  ProviderCapabilityCheck,
  ProviderDescriptor,
  StreamFormat,
} from "../core/ports.ts";
import { createNodeProcessExec } from "./process-exec.ts";

export const EXIT_PRECONDITION = 2;

const PROBE_TIMEOUT_MS = 8_000;
const VERSION_RE = /(\d+(?:\.\d+)+)/;
const BARE_NAME_RE = /^[A-Za-z0-9._-]+$/;

function isRegularExecutable(filePath: string): boolean {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return false;
    }
    if (process.platform !== "win32") {
      accessSync(filePath, fsConstants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function tryRealpath(targetPath: string): string {
  try {
    return realpathSync(targetPath);
  } catch {
    return resolve(targetPath);
  }
}

export function isPathInsideWorkspace(workspaceDir: string, candidatePath: string): boolean {
  const realRoot = tryRealpath(workspaceDir);
  const realCandidate = tryRealpath(candidatePath);
  const rel = relative(realRoot, realCandidate);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

function findExecutableInFolder(
  folder: string,
  binaryName: string,
  suffixes: readonly string[],
  workspaceDir?: string,
): string | undefined {
  for (const suffix of suffixes) {
    const candidate = join(folder, `${binaryName}${suffix}`);
    if (!isRegularExecutable(candidate)) {
      continue;
    }
    if (workspaceDir !== undefined && isPathInsideWorkspace(workspaceDir, candidate)) {
      continue;
    }
    return candidate;
  }
  return undefined;
}

export function locateSafeBinary(
  binaryName: string,
  pathEnv: string,
  workspaceDir?: string,
): string | undefined {
  if (!BARE_NAME_RE.test(binaryName) || binaryName === "." || binaryName === "..") {
    return undefined;
  }
  const suffixes = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const folder of pathEnv.split(delimiter)) {
    if (folder.length === 0 || !isAbsolute(folder)) {
      continue;
    }
    const match = findExecutableInFolder(folder, binaryName, suffixes, workspaceDir);
    if (match !== undefined) {
      return match;
    }
  }
  return undefined;
}

type BinaryResolution =
  | { readonly ok: true; readonly resolvedPath: string }
  | { readonly ok: false; readonly reason: string };

export function resolveProviderBinary(
  descriptor: ProviderDescriptor,
  options: ProbeOptions,
): BinaryResolution {
  if (options.binaryOverride !== undefined) {
    const raw = options.binaryOverride;
    if (raw.trim().length === 0 || hasControlChar(raw)) {
      return { ok: false, reason: "binary override path is invalid" };
    }
    if (!options.binaryFromCli && !isAbsolute(raw)) {
      return { ok: false, reason: "trusted binary override must be an absolute path" };
    }
    const resolved = resolve(raw);
    if (!isRegularExecutable(resolved)) {
      return { ok: false, reason: `binary override "${raw}" is not an executable regular file` };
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
  const located = locateSafeBinary(descriptor.binary, pathEnv, options.workspaceDir);
  if (located === undefined) {
    return {
      ok: false,
      reason: `${descriptor.binary} not found on safe absolute PATH`,
    };
  }
  return { ok: true, resolvedPath: located };
}

async function probeStreamCapability(
  descriptor: ProviderDescriptor,
  resolvedPath: string,
  exec: ProcessExecPort,
  env: Readonly<Record<string, string | undefined>>,
): Promise<{
  readonly streamFormat: StreamFormat;
  readonly advisories: readonly CapabilityAdvisory[];
}> {
  if (descriptor.streamFormat !== "jsonl" || descriptor.streamArgs.length === 0) {
    return { streamFormat: "text", advisories: [] };
  }
  const probeArgs = descriptor.streamProbeArgs ?? ["--help"];
  const expectedToken = descriptor.streamProbeToken ?? descriptor.streamArgs[0] ?? "";
  const result = await exec.run({
    command: resolvedPath,
    args: probeArgs,
    timeoutMs: PROBE_TIMEOUT_MS,
    env,
  });
  const combined = `${result.stdout}\n${result.stderr}`;
  if (!result.missingBinary && result.exitCode === 0 && combined.includes(expectedToken)) {
    return { streamFormat: "jsonl", advisories: [] };
  }
  const detail = result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode ?? 1}`;
  const advisory: CapabilityAdvisory = {
    code: "preferred_unavailable",
    preferred: `${descriptor.binary} ${descriptor.streamArgs.join(" ")}`,
    fallback: "text",
    reason: `native JSONL stream flag "${expectedToken}" unavailable (${detail.slice(0, 120)})`,
    tradeOff:
      "Falls back to line-oriented plain-text event output without structured tool metadata.",
    installHint: descriptor.installHint,
  };
  return { streamFormat: "text", advisories: [advisory] };
}

export async function probeProviderCapability(
  descriptor: ProviderDescriptor,
  options: ProbeOptions,
  exec: ProcessExecPort = createNodeProcessExec(),
): Promise<ProviderCapabilityCheck> {
  const resolved = resolveProviderBinary(descriptor, options);
  if (!resolved.ok) {
    return {
      ok: false,
      providerId: descriptor.id,
      binary: descriptor.binary,
      mode: "required_fail_fast",
      exitCode: EXIT_PRECONDITION,
      reason: resolved.reason,
      installHint: descriptor.installHint,
      advisories: [],
    };
  }
  const versionRun = await exec.run({
    command: resolved.resolvedPath,
    args: descriptor.versionArgs,
    timeoutMs: PROBE_TIMEOUT_MS,
    env: options.env,
  });
  if (versionRun.missingBinary || versionRun.exitCode !== 0) {
    return {
      ok: false,
      providerId: descriptor.id,
      binary: descriptor.binary,
      mode: "required_fail_fast",
      exitCode: EXIT_PRECONDITION,
      reason: versionRun.stderr.trim() || versionRun.stdout.trim() || `exit ${versionRun.exitCode}`,
      installHint: descriptor.installHint,
      advisories: [],
    };
  }
  const version = VERSION_RE.exec(`${versionRun.stdout}\n${versionRun.stderr}`)?.[1];
  const stream = await probeStreamCapability(descriptor, resolved.resolvedPath, exec, options.env);
  return {
    ok: true,
    providerId: descriptor.id,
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
    probeProvider: (descriptor, options) => probeProviderCapability(descriptor, options, exec),
  };
}

export const formatMissingProvider = (
  check: Extract<ProviderCapabilityCheck, { ok: false }>,
): string =>
  `Missing required provider "${check.providerId}" (${check.binary}): ${check.reason}\n${check.installHint}`;

export const formatCapabilityAdvisory = (advisory: CapabilityAdvisory): string =>
  `advisory [${advisory.code}]: ${advisory.preferred} unavailable (${advisory.reason}); using ${advisory.fallback}. ${advisory.installHint}`;
