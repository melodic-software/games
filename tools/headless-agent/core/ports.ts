import type {
  CapabilityMode,
  EXIT_PRECONDITION,
  CapabilityAdvisory as PreflightCapabilityAdvisory,
} from "@melodic-software/command-runtime/preflight";

export type SandboxMode = "read-only" | "workspace-write" | "unsandboxed";
export type SafeSandboxMode = "read-only" | "workspace-write";
export type PromptDelivery = "stdin" | "arg-after-double-dash" | "flag";
export type StreamFormat = "jsonl" | "text";

export interface SandboxFlagMap {
  readonly "read-only": readonly string[];
  readonly "workspace-write": readonly string[];
  readonly unsandboxed: readonly string[];
}

export interface IsolationSettingsFile {
  readonly envVar: string;
  readonly content: Readonly<Record<string, unknown>>;
}

export interface HarnessDescriptor {
  readonly format: "harness";
  readonly version: 1;
  readonly id: string;
  readonly binary: string;
  readonly displayName: string;
  readonly installHint: string;
  readonly minVersion?: string | undefined;
  readonly versionArgs: readonly string[];
  readonly headlessArgs: readonly string[];
  readonly modelFlag: string;
  readonly sandboxFlags: SandboxFlagMap;
  readonly promptDelivery: PromptDelivery;
  readonly promptFlag?: string | undefined;
  readonly stdinArg?: string | undefined;
  readonly streamFormat: StreamFormat;
  readonly streamArgs: readonly string[];
  readonly streamProbeArgs?: readonly string[] | undefined;
  readonly streamProbeToken?: string | undefined;
  readonly subscriptionAuthEnvVars: readonly string[];
  readonly meteredApiEnvVars: readonly string[];
  readonly isolationSettingsFile?: IsolationSettingsFile | undefined;
  readonly workspaceIsolationUnverified?: boolean | undefined;
  readonly authModeDescription: string;
}

export interface TrustedPolicy {
  readonly format: "headless-agent-policy";
  readonly version: 1;
  readonly defaultHarness: string;
  readonly defaultTimeoutSeconds: number;
  readonly maxTimeoutSeconds: number;
  readonly defaultSandbox: SandboxMode;
  readonly allowUnsandboxed: boolean;
  readonly allowMeteredApi: boolean;
  readonly allowRepoSandboxRaise: boolean;
  readonly allowRepoHarnessOverride: boolean;
  readonly maxOutputBytes: number;
  readonly binaryOverrides: Readonly<Record<string, string>>;
}

export interface RepoLocalConfig {
  readonly defaultHarness?: string | undefined;
  readonly defaultModel?: string | undefined;
  readonly defaultTimeoutSeconds?: number | undefined;
  readonly defaultSandbox?: SafeSandboxMode | undefined;
}

export interface ConfigWarning {
  readonly code:
    | "blocked_privileged_key"
    | "blocked_unsandboxed"
    | "blocked_sandbox_raise"
    | "blocked_harness_override"
    | "dropped_repo_model"
    | "clamped_timeout"
    | "argv_prompt_exposure"
    | "invalid_repo_value";
  readonly key: string;
  readonly message: string;
}

export interface CliOverrides {
  readonly harness?: string | undefined;
  readonly model?: string | undefined;
  readonly timeoutSeconds?: number | undefined;
  readonly sandbox?: SandboxMode | undefined;
  readonly binaryPath?: string | undefined;
  readonly allowMeteredApi?: boolean | undefined;
}

export interface EffectiveConfig {
  readonly harness: string;
  readonly model?: string | undefined;
  readonly timeoutSeconds: number;
  readonly sandbox: SandboxMode;
  readonly allowUnsandboxed: boolean;
  readonly allowMeteredApi: boolean;
  readonly maxOutputBytes: number;
  readonly binaryOverride?: string | undefined;
  readonly binaryOverrideSource?: "cli" | "trusted-config" | undefined;
}

export interface MergedConfigResult {
  readonly effective: EffectiveConfig;
  readonly warnings: readonly ConfigWarning[];
  readonly rejectedRepoKeys: readonly string[];
}

export interface InvocationRequest {
  readonly prompt: string;
  readonly sandbox: SandboxMode;
  readonly allowUnsandboxed: boolean;
  readonly allowMeteredApi: boolean;
  readonly streamFormat: StreamFormat;
  readonly model?: string | undefined;
  readonly binaryOverride?: string | undefined;
  readonly baseEnv: Readonly<Record<string, string | undefined>>;
}

export interface InvocationPlan {
  readonly binary: string;
  readonly args: readonly string[];
  readonly stdinPayload?: string | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly strippedEnvVars: readonly string[];
  readonly streamFormat: StreamFormat;
}

export type AgentEvent =
  | {
      readonly kind: "message";
      readonly text: string;
      readonly delta?: boolean | undefined;
      readonly raw?: unknown;
    }
  | { readonly kind: "tool"; readonly text: string; readonly raw?: unknown }
  | { readonly kind: "error"; readonly text: string; readonly raw?: unknown }
  | { readonly kind: "result"; readonly text: string; readonly raw?: unknown }
  | { readonly kind: "raw"; readonly text: string; readonly raw?: unknown };

export type CapabilityAdvisory =
  | PreflightCapabilityAdvisory
  | (Omit<PreflightCapabilityAdvisory, "code"> & {
      readonly code: "workspace_isolation_unverified";
    });

export type HarnessCapabilityCheck =
  | {
      readonly ok: true;
      readonly harnessId: string;
      readonly binary: string;
      readonly mode: Extract<CapabilityMode, "required_fail_fast">;
      readonly resolvedPath: string;
      readonly version?: string | undefined;
      readonly streamFormat: StreamFormat;
      readonly advisories: readonly CapabilityAdvisory[];
    }
  | {
      readonly ok: false;
      readonly harnessId: string;
      readonly binary: string;
      readonly mode: Extract<CapabilityMode, "required_fail_fast">;
      readonly exitCode: typeof EXIT_PRECONDITION;
      readonly reason: string;
      readonly installHint: string;
      readonly advisories: readonly CapabilityAdvisory[];
    };

export interface ProcessExecSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdinPayload?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onStdoutChunk?: ((chunk: string) => void) | undefined;
}

export interface ProcessExecResult {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly aborted: boolean;
  readonly missingBinary: boolean;
  readonly truncated: boolean;
}

export interface ProcessExecPort {
  run(spec: ProcessExecSpec): Promise<ProcessExecResult>;
}

export interface ProbeOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workspaceDir?: string | undefined;
  readonly binaryOverride?: string | undefined;
  readonly binaryFromCli?: boolean | undefined;
}

export interface CapabilityProbePort {
  probeHarness(
    descriptor: HarnessDescriptor,
    options: ProbeOptions,
  ): Promise<HarnessCapabilityCheck>;
}

export interface HarnessCatalogPort {
  list(): readonly HarnessDescriptor[];
  get(id: string): HarnessDescriptor | undefined;
}
