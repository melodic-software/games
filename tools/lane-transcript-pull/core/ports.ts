import type { MatchedArtifact, RawArtifactItem } from "./artifact-model.ts";
import type { PrivateKeyBundle } from "./envelope.ts";
import type { PullPolicy } from "./policy.ts";

export interface ExecOptions {
  readonly cwd?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}

export interface ProcessResult {
  readonly code: number | null;
  readonly stdoutText: string;
  readonly stdoutBytes: Uint8Array;
  readonly stderrText: string;
  readonly timedOut: boolean;
  readonly notFound: boolean;
}

export interface ProcessRunnerPort {
  exec(command: string, args: readonly string[], options?: ExecOptions): Promise<ProcessResult>;
}

export interface CommandProbeHit {
  readonly available: boolean;
  readonly binaryPath?: string | undefined;
  readonly version?: string | undefined;
  readonly detail?: string | undefined;
}

export interface CommandProbePort {
  resolveBinary(binary: string): Promise<string | undefined>;
  probeCommand(
    binary: string,
    args: readonly string[],
    versionPattern?: RegExp,
  ): Promise<CommandProbeHit>;
}

export type DownloadStrategy = "run_download" | "api_zip";

export interface ArtifactListQuery {
  readonly repo: string;
  readonly runId?: string | undefined;
  readonly artifactId?: number | undefined;
  readonly limit: number;
}

export interface ArtifactDownloadSpec {
  readonly repo: string;
  readonly artifact: MatchedArtifact;
  readonly strategy: DownloadStrategy;
  readonly maxArchiveBytes: number;
}

export interface ExtractedArchive {
  readonly entries: ReadonlyMap<string, Uint8Array>;
}

export interface ArtifactSourcePort {
  listArtifacts(query: ArtifactListQuery): Promise<readonly RawArtifactItem[]>;
  downloadSingle(spec: ArtifactDownloadSpec): Promise<ExtractedArchive>;
}

export interface KeyLoadRequest {
  readonly keyFile?: string | undefined;
  readonly policy: PullPolicy;
}

export interface LoadedPrivateKey {
  readonly source: string;
  readonly bundle: PrivateKeyBundle;
}

export interface KeyStorePort {
  loadPrivateKey(request: KeyLoadRequest): Promise<LoadedPrivateKey>;
}
