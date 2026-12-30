import { z } from "zod";

import {
  DEFAULT_SSH_COMMAND,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_WSL_COMMAND,
  detectLocalOs,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  type ResolvedHostInspectConfig,
  type TargetConfig,
  type TargetOs,
} from "./config-types.ts";

const VALID_TARGET_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const VALID_SSH_HOST = /^[a-zA-Z0-9][a-zA-Z0-9._:@-]{0,127}$/;
const VALID_WSL_DISTRO = /^[A-Za-z0-9._-]+$/;
const VALID_EXECUTABLE_COMMAND = /^[a-zA-Z0-9._:/\\-]+$/;
const UNSAFE_PATH_CHARS = /[\0\r\n;|&$`<>]/;
const UNSAFE_CMD_CHARS = /[\0\r\n]/;
const WINDOWS_DRIVE_ROOT = /^[A-Za-z]:[\\/]/;

function isAbsolutePathForOs(trimmed: string, targetOs: TargetOs): boolean {
  if (targetOs === "windows") {
    return trimmed.startsWith("/") || trimmed.startsWith("\\") || WINDOWS_DRIVE_ROOT.test(trimmed);
  }
  return trimmed.startsWith("/");
}

function validateSafePath(value: string, fieldName: string, targetOs: TargetOs): void {
  const trimmed = value.trim();
  if (trimmed === "" || UNSAFE_PATH_CHARS.test(value)) {
    throw new Error(`Invalid ${fieldName}: contains empty value or forbidden shell characters.`);
  }
  if (trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    throw new Error(
      `Invalid ${fieldName}: tilde (~) paths are not expanded; specify an absolute path instead.`,
    );
  }
  if (!isAbsolutePathForOs(trimmed, targetOs)) {
    throw new Error(`Invalid ${fieldName}: must be an absolute path for ${targetOs}.`);
  }
}

function validateCommandString(value: string, context: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || UNSAFE_CMD_CHARS.test(trimmed)) {
    throw new Error(`Invalid sshCommand ${context}.`);
  }
  return trimmed;
}

function validateExecutableCommand(value: string, fieldName: string, context: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || !VALID_EXECUTABLE_COMMAND.test(trimmed)) {
    throw new Error(
      `Invalid ${fieldName} ${context}: must be a simple executable name or path without whitespace or shell metacharacters.`,
    );
  }
  return trimmed;
}

const RawTargetSchema = z.object({
  name: z
    .string()
    .regex(VALID_TARGET_NAME, "Target name must start with an alphanumeric character."),
  label: z.string().min(1).max(120).optional(),
  transport: z.enum(["local", "ssh", "wsl-interop", "wsl-exec"]),
  sshHost: z.string().optional(),
  sshCommand: z.string().min(1).optional(),
  powershellCommand: z.string().min(1).optional(),
  wslDistro: z.string().optional(),
  wslCommand: z.string().min(1).optional(),
  os: z.enum(["linux", "windows", "darwin"]).optional(),
  reposRoot: z.string().min(1).optional(),
  worktreeRoots: z.array(z.string().min(1)).optional(),
  vhdxSearchRoots: z.array(z.string().min(1)).max(16).optional(),
  allowCrossUserGitRepos: z.boolean().optional(),
  timeoutMs: z.number().int().min(MIN_TIMEOUT_MS).max(MAX_TIMEOUT_MS).optional(),
});

const RawConfigSchema = z.object({
  sshCommand: z.string().min(1).optional(),
  powershellCommand: z.string().min(1).optional(),
  wslCommand: z.string().min(1).optional(),
  defaultTimeoutMs: z.number().int().min(MIN_TIMEOUT_MS).max(MAX_TIMEOUT_MS).optional(),
  targets: z.array(RawTargetSchema).min(1),
});

type RawTarget = z.infer<typeof RawTargetSchema>;

interface TargetDefaults {
  readonly topSshCommand: string;
  readonly topPowerShellCommand?: string | undefined;
  readonly topWslCommand?: string | undefined;
  readonly defaultTimeoutMs: number;
  readonly platform: string;
}

function resolveTargetOs(raw: RawTarget, platform: string): TargetOs {
  if (raw.transport === "wsl-interop") {
    if (raw.os !== undefined && raw.os !== "windows") {
      throw new Error(
        `Invalid os for target "${raw.name}": wsl-interop transport only supports os "windows".`,
      );
    }
    return "windows";
  }
  if (raw.transport === "wsl-exec") {
    if (raw.os !== undefined && raw.os !== "linux") {
      throw new Error(
        `Invalid os for target "${raw.name}": wsl-exec transport only supports os "linux".`,
      );
    }
    return "linux";
  }
  return raw.os ?? (raw.transport === "local" ? detectLocalOs(platform) : "linux");
}

function validateTargetRoots(
  raw: RawTarget,
  resolvedOs: TargetOs,
): { readonly worktreeRoots: readonly string[]; readonly vhdxSearchRoots?: readonly string[] } {
  if (raw.reposRoot !== undefined) {
    validateSafePath(raw.reposRoot, "reposRoot", resolvedOs);
  }
  const worktreeRoots = raw.worktreeRoots ?? [];
  for (const root of worktreeRoots) {
    validateSafePath(root, "worktreeRoots", resolvedOs);
  }
  const vhdxSearchRoots = raw.vhdxSearchRoots;
  if (vhdxSearchRoots !== undefined) {
    if (resolvedOs !== "windows") {
      throw new Error(
        `Invalid vhdxSearchRoots for target "${raw.name}": vhdxSearchRoots is only supported for Windows targets.`,
      );
    }
    for (const root of vhdxSearchRoots) {
      validateSafePath(root, "vhdxSearchRoots", "windows");
    }
  }
  return { worktreeRoots, ...(vhdxSearchRoots === undefined ? {} : { vhdxSearchRoots }) };
}

function validateWslDistro(raw: RawTarget): string | undefined {
  if (raw.transport === "wsl-exec") {
    if (raw.wslDistro === undefined || !VALID_WSL_DISTRO.test(raw.wslDistro)) {
      throw new Error(
        `Invalid wslDistro for target "${raw.name}": required for wsl-exec transport and must match [A-Za-z0-9._-]+.`,
      );
    }
    return raw.wslDistro;
  }
  if (raw.wslDistro !== undefined) {
    throw new Error(
      `Invalid wslDistro for target "${raw.name}": wslDistro is only allowed when transport is "wsl-exec".`,
    );
  }
  return undefined;
}

function resolveTargetCommands(raw: RawTarget, defaults: TargetDefaults) {
  const ctx = `for target "${raw.name}"`;
  const sshCommand = validateCommandString(raw.sshCommand ?? defaults.topSshCommand, ctx);
  const rawPs = raw.powershellCommand ?? defaults.topPowerShellCommand;
  const powershellCommand =
    rawPs === undefined ? undefined : validateExecutableCommand(rawPs, "powershellCommand", ctx);
  const rawWsl = raw.wslCommand ?? defaults.topWslCommand;
  const wslCommand =
    rawWsl === undefined
      ? raw.transport === "wsl-exec"
        ? DEFAULT_WSL_COMMAND
        : undefined
      : validateExecutableCommand(rawWsl, "wslCommand", ctx);
  return { sshCommand, powershellCommand, wslCommand };
}

function normalizeTarget(raw: RawTarget, defaults: TargetDefaults): TargetConfig {
  if (raw.transport === "ssh" && (raw.sshHost === undefined || !VALID_SSH_HOST.test(raw.sshHost))) {
    throw new Error(
      `Invalid sshHost for target "${raw.name}": must be non-empty, start with an alphanumeric character, and contain no whitespace or shell characters.`,
    );
  }
  const wslDistro = validateWslDistro(raw);
  const resolvedOs = resolveTargetOs(raw, defaults.platform);
  const { worktreeRoots, vhdxSearchRoots } = validateTargetRoots(raw, resolvedOs);
  const { sshCommand, powershellCommand, wslCommand } = resolveTargetCommands(raw, defaults);

  return {
    name: raw.name,
    ...(raw.label === undefined ? {} : { label: raw.label }),
    transport: raw.transport,
    ...(raw.sshHost === undefined ? {} : { sshHost: raw.sshHost }),
    sshCommand,
    ...(powershellCommand === undefined ? {} : { powershellCommand }),
    ...(wslDistro === undefined ? {} : { wslDistro }),
    ...(wslCommand === undefined ? {} : { wslCommand }),
    os: resolvedOs,
    ...(raw.reposRoot === undefined ? {} : { reposRoot: raw.reposRoot }),
    worktreeRoots,
    ...(vhdxSearchRoots === undefined ? {} : { vhdxSearchRoots }),
    ...(raw.allowCrossUserGitRepos ? { allowCrossUserGitRepos: true } : {}),
    timeoutMs: raw.timeoutMs ?? defaults.defaultTimeoutMs,
  };
}

export function parseHostInspectConfig(
  rawJson: string,
  platform = "linux",
): Omit<ResolvedHostInspectConfig, "source" | "configPath"> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid host-inspect config JSON: ${detail}`);
  }
  const parsed = RawConfigSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error(`Invalid host-inspect config: ${parsed.error.issues[0]?.message ?? "schema"}`);
  }
  const topSshCommand = validateCommandString(
    parsed.data.sshCommand ?? DEFAULT_SSH_COMMAND,
    "in host-inspect config",
  );
  const topPowerShellCommand =
    parsed.data.powershellCommand === undefined
      ? undefined
      : validateExecutableCommand(
          parsed.data.powershellCommand,
          "powershellCommand",
          "in host-inspect config",
        );
  const topWslCommand =
    parsed.data.wslCommand === undefined
      ? undefined
      : validateExecutableCommand(parsed.data.wslCommand, "wslCommand", "in host-inspect config");
  const defaultTimeoutMs = parsed.data.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  const seenNames = new Set<string>();
  const targets: TargetConfig[] = [];
  const defaults: TargetDefaults = {
    topSshCommand,
    topPowerShellCommand,
    topWslCommand,
    defaultTimeoutMs,
    platform,
  };
  for (const raw of parsed.data.targets) {
    const lowered = raw.name.toLowerCase();
    if (seenNames.has(lowered)) {
      throw new Error(`Duplicate target name in host-inspect config: ${raw.name}`);
    }
    seenNames.add(lowered);
    targets.push(normalizeTarget(raw, defaults));
  }
  return {
    sshCommand: topSshCommand,
    ...(topPowerShellCommand === undefined ? {} : { powershellCommand: topPowerShellCommand }),
    ...(topWslCommand === undefined ? {} : { wslCommand: topWslCommand }),
    defaultTimeoutMs,
    targets,
  };
}
