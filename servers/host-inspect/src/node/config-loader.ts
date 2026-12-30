import { homedir } from "node:os";
import { join } from "node:path";

import { nodeFsPort } from "@melodic-software/harness-registrar";

import { parseHostInspectConfig as parseConfigPure } from "../core/config-schema.ts";
import {
  CONFIG_ENV_VAR,
  type ConfigEnvPort,
  type ConfigFsPort,
  DEFAULT_SSH_COMMAND,
  DEFAULT_TIMEOUT_MS,
  detectLocalOs,
  type ResolvedHostInspectConfig,
  type TargetConfig,
} from "../core/config-types.ts";

const defaultConfigEnvPort: ConfigEnvPort = {
  get: (name) => process.env[name],
  homedir: () => homedir(),
  platform: () => process.platform,
};

export interface LoadConfigOptions {
  readonly configPath?: string | undefined;
  readonly fs?: ConfigFsPort | undefined;
  readonly env?: ConfigEnvPort | undefined;
}

export function parseHostInspectConfig(
  rawJson: string,
  platform: NodeJS.Platform = process.platform,
): Omit<ResolvedHostInspectConfig, "source" | "configPath"> {
  return parseConfigPure(rawJson, platform);
}

/** One config file can serve both sides of WSL, so a local target set to Windows may run on Linux. */
export function withRunningOs(target: TargetConfig): TargetConfig {
  return target.transport === "local" && target.os === "windows"
    ? { ...target, os: detectLocalOs(process.platform) }
    : target;
}

export async function loadHostInspectConfig(
  options: LoadConfigOptions = {},
): Promise<ResolvedHostInspectConfig> {
  const fs = options.fs ?? nodeFsPort;
  const env = options.env ?? defaultConfigEnvPort;
  const explicitPath = options.configPath ?? env.get(CONFIG_ENV_VAR)?.trim();
  const hasExplicit = explicitPath !== undefined && explicitPath !== "";
  const effectivePath = hasExplicit
    ? explicitPath
    : join(env.homedir(), ".config", "host-inspect", "targets.json");

  const raw = await fs.readFile(effectivePath);
  if (raw === undefined) {
    if (hasExplicit) {
      throw new Error(`Host-inspect config file not found at ${effectivePath}`);
    }
    return {
      source: "implicit-local",
      sshCommand: DEFAULT_SSH_COMMAND,
      defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
      targets: [
        {
          name: "local",
          label: "Local host",
          transport: "local",
          sshCommand: DEFAULT_SSH_COMMAND,
          os: detectLocalOs(env.platform()),
          worktreeRoots: [],
          timeoutMs: DEFAULT_TIMEOUT_MS,
        },
      ],
    };
  }

  const parsed = parseConfigPure(raw, env.platform());
  return { source: "file", configPath: effectivePath, ...parsed };
}
