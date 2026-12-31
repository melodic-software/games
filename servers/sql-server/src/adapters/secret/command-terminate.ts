import path from "node:path";

import { system32Path } from "../../kernel/session/path-guard.ts";

interface CommandStreamLike {
  on(event: "data", listener: (chunk: Buffer | Uint8Array | string) => void): unknown;
  on(event: "error", listener: () => void): unknown;
  destroy?: () => unknown;
}

export interface CommandChildProcess {
  readonly pid?: number | undefined;
  readonly stdout?: CommandStreamLike | null | undefined;
  readonly stderr?: CommandStreamLike | null | undefined;
  kill(signal?: NodeJS.Signals | number): unknown;
  on(event: "error", listener: () => void): unknown;
  on(event: "exit", listener: () => void): unknown;
  on(
    event: "close",
    listener: (exitCode: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
}

export type CommandExecFileFn = (
  file: string,
  args: readonly string[],
  options: { readonly windowsHide: boolean; readonly timeout: number },
  callback: (error: Error | null) => void,
) => unknown;

export type CommandKillFn = (pid: number, signal?: NodeJS.Signals | number) => unknown;

export interface TerminateOptions {
  readonly child: CommandChildProcess | undefined;
  readonly exited: () => boolean;
  readonly platform: NodeJS.Platform | string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs: number;
  readonly kill: CommandKillFn;
  readonly execFile: CommandExecFileFn;
}

function taskkillPath(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const system32 = system32Path(env);
  return system32 === undefined ? undefined : path.win32.join(system32, "taskkill.exe");
}

export function terminateProcessTree({
  child,
  exited,
  platform,
  env,
  timeoutMs,
  kill,
  execFile,
}: TerminateOptions): Promise<boolean> {
  const pid = child?.pid;
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) {
    return Promise.resolve(false);
  }
  if (platform !== "win32") {
    try {
      kill(-pid, "SIGKILL");
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }
  if (exited()) {
    return Promise.resolve(false);
  }
  const fallback = (): boolean => {
    try {
      child?.kill();
    } catch {
      // Why: the child may have already exited before fallback termination.
    }
    return false;
  };
  const taskkill = taskkillPath(env);
  if (taskkill === undefined) {
    return Promise.resolve(fallback());
  }
  return new Promise<boolean>((resolve) => {
    try {
      execFile(
        taskkill,
        ["/pid", String(pid), "/T", "/F"],
        { windowsHide: true, timeout: timeoutMs },
        (error) => {
          resolve(error ? fallback() : true);
        },
      );
    } catch {
      resolve(fallback());
    }
  });
}
