interface ExecResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly notStarted?: boolean | undefined;
  readonly timedOut?: boolean | undefined;
  readonly aborted?: boolean | undefined;
}

interface ExecBinaryResult {
  readonly stdout: Buffer;
  readonly stderr: string;
  readonly exitCode: number;
  readonly timedOut?: boolean | undefined;
  readonly aborted?: boolean | undefined;
}

export interface ExecPort {
  execFile(
    command: string,
    args: readonly string[],
    options: { readonly timeoutMs: number; readonly signal?: AbortSignal | undefined },
  ): Promise<ExecResult>;
  execFileBuffer?(
    command: string,
    args: readonly string[],
    options: {
      readonly timeoutMs: number;
      readonly maxBufferBytes: number;
      readonly signal?: AbortSignal | undefined;
    },
  ): Promise<ExecBinaryResult>;
}

export interface ClockPort {
  now(): number;
  /** Rejects with an `ABORTED` error when `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal | undefined): Promise<void>;
}
