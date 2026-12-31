export interface CheckRunSummary {
  readonly id: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly annotationsCount: number;
}

export interface WorkflowJobRecord {
  readonly id: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
}

export interface ChecksReadPort {
  readPrHeadSha(repo: string, prNumber: number, signal?: AbortSignal): Promise<string>;
  listCheckRuns(
    repo: string,
    headSha: string,
    signal?: AbortSignal,
  ): Promise<readonly CheckRunSummary[]>;
  listCheckAnnotations(
    repo: string,
    checkRunId: number,
    signal?: AbortSignal,
  ): Promise<readonly unknown[]>;
  listRunJobs(
    repo: string,
    runId: number,
    signal?: AbortSignal,
  ): Promise<readonly WorkflowJobRecord[]>;
  findLatestFailedRunId(
    repo: string,
    prNumber: number,
    signal?: AbortSignal,
  ): Promise<number | undefined>;
}

export interface LogArchivePort {
  downloadRunLogsZip(
    repo: string,
    runId: number,
    maxArchiveBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array>;
}

export interface ProcessSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly timeoutMs?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly cwd?: string | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ProcessOutcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stdoutBytes: Uint8Array;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly aborted?: boolean | undefined;
  readonly missingBinary: boolean;
}

export interface ProcessRunnerPort {
  run(spec: ProcessSpec): Promise<ProcessOutcome>;
}
