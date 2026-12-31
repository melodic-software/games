export const DEFAULT_SSH_COMMAND = "ssh";
export const DEFAULT_WSL_COMMAND = "wsl.exe";
export const DEFAULT_TIMEOUT_MS = 8000;
export const MIN_TIMEOUT_MS = 1000;
export const MAX_TIMEOUT_MS = 60_000;
export const CONFIG_ENV_VAR = "HOST_INSPECT_CONFIG";

export type TargetOs = "linux" | "windows" | "darwin";
type TargetTransport = "local" | "ssh" | "wsl-interop" | "wsl-exec";

export interface TargetConfig {
  readonly name: string;
  readonly label?: string | undefined;
  readonly transport: TargetTransport;
  readonly sshHost?: string | undefined;
  readonly sshCommand: string;
  readonly powershellCommand?: string | undefined;
  readonly wslDistro?: string | undefined;
  readonly wslCommand?: string | undefined;
  readonly os: TargetOs;
  readonly reposRoot?: string | undefined;
  readonly worktreeRoots: readonly string[];
  readonly vhdxSearchRoots?: readonly string[] | undefined;
  readonly allowCrossUserGitRepos?: boolean | undefined;
  readonly timeoutMs: number;
}

export interface HostIdentity {
  readonly target: string;
  readonly label?: string | undefined;
  readonly transport: TargetTransport;
  readonly os: TargetOs;
}

export interface ResolvedHostInspectConfig {
  readonly source: "file" | "implicit-local";
  readonly configPath?: string | undefined;
  readonly sshCommand: string;
  readonly powershellCommand?: string | undefined;
  readonly wslCommand?: string | undefined;
  readonly defaultTimeoutMs: number;
  readonly targets: readonly TargetConfig[];
}

export interface ConfigFsPort {
  readFile(path: string): Promise<string | undefined>;
}

export interface ConfigEnvPort {
  get(name: string): string | undefined;
  homedir(): string;
  platform(): string;
}

export function detectLocalOs(platform: string): TargetOs {
  if (platform === "win32") {
    return "windows";
  }
  if (platform === "darwin") {
    return "darwin";
  }
  return "linux";
}

export function hostIdentity(target: TargetConfig): HostIdentity {
  return {
    target: target.name,
    ...(target.label === undefined ? {} : { label: target.label }),
    transport: target.transport,
    os: target.os,
  };
}
