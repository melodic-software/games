import { execFile as nodeExecFile, spawn as nodeSpawn } from "node:child_process";

import {
  parseCommandOutput,
  SECRET_COMMAND_CODES,
  type SecretCommandCode,
  SecretCommandError,
  type SecretCommandErrorOptions,
  SOFT_EXIT_CODE,
} from "./command-error.ts";
import {
  type CommandChildProcess,
  type CommandExecFileFn,
  type CommandKillFn,
  terminateProcessTree,
} from "./command-terminate.ts";

export {
  type CommandExecFileFn,
  type CommandKillFn,
  SECRET_COMMAND_CODES,
  SecretCommandError,
  SOFT_EXIT_CODE,
};

export type CommandSpawnFn = (
  command: string,
  args: readonly string[],
  options: {
    readonly shell: false;
    readonly windowsHide: true;
    readonly stdio: ["ignore", "pipe", "ignore"];
    readonly cwd: string;
    readonly env: Record<string, string>;
    readonly detached: boolean;
  },
) => CommandChildProcess;

export interface CommandClock {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export type CommandWorkingDir = string | (() => string | Promise<string>);

export interface CommandProcessRunnerOptions {
  readonly spawn?: CommandSpawnFn;
  readonly execFile?: CommandExecFileFn;
  readonly kill: CommandKillFn;
  readonly platform: NodeJS.Platform | string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly childEnv: Record<string, string>;
  readonly cwd: CommandWorkingDir;
  readonly timeoutMs: number;
  readonly maxStdoutBytes: number;
  readonly clock: CommandClock;
}

export interface CommandAttempt {
  readonly promise: Promise<string>;
  readonly stop: () => void;
}

export function createCommandProcessRunner({
  spawn = nodeSpawn as unknown as CommandSpawnFn,
  execFile = nodeExecFile,
  kill,
  platform,
  env,
  childEnv,
  cwd,
  timeoutMs,
  maxStdoutBytes,
  clock,
}: CommandProcessRunnerOptions): (command: readonly string[], label?: string) => CommandAttempt {
  function runInDir(
    command: readonly string[],
    label: string | undefined,
    dir: string,
  ): CommandAttempt {
    let stop = (): void => {};
    const promise = new Promise<string>((resolve, reject) => {
      let settled = false;
      let ending = false;
      let exited = false;
      let timer: unknown;
      let child: CommandChildProcess | undefined;
      const destroyStreams = (): void => {
        child?.stdout?.destroy?.();
        child?.stderr?.destroy?.();
      };
      const fail = (code: SecretCommandCode, details: SecretCommandErrorOptions = {}): void => {
        if (settled) {
          return;
        }
        settled = true;
        clock.clearTimeout(timer);
        destroyStreams();
        reject(new SecretCommandError(code, { label, ...details }));
      };
      const endTree = (code: SecretCommandCode, details?: SecretCommandErrorOptions): void => {
        if (settled || ending) {
          return;
        }
        ending = true;
        clock.clearTimeout(timer);
        const finish = (reached: boolean): void => {
          const unclean = !reached && code === "secret-command-timeout";
          fail(unclean ? "secret-command-timeout-unclean" : code, details);
        };
        void terminateProcessTree({
          child,
          exited: () => exited,
          platform,
          env,
          timeoutMs,
          kill,
          execFile,
        }).then(finish, () => finish(false));
      };
      stop = () => endTree("secret-command-closed");

      try {
        child = spawn(command[0] as string, command.slice(1), {
          shell: false,
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
          cwd: dir,
          env: childEnv,
          detached: platform !== "win32",
        });
      } catch {
        fail("secret-command-spawn-failed");
        return;
      }
      timer = clock.setTimeout(
        () => endTree("secret-command-timeout", { timedOut: true }),
        timeoutMs,
      );

      const chunks: Buffer[] = [];
      let bytes = 0;
      child.stdout?.on("data", (chunk) => {
        if (settled || ending) {
          return;
        }
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.length;
        if (bytes > maxStdoutBytes) {
          endTree("secret-command-output-too-large");
        } else {
          chunks.push(buffer);
        }
      });
      child.stdout?.on("error", () => {});
      child.stderr?.on("error", () => {});
      child.on("error", () => {
        if (!ending) {
          fail("secret-command-spawn-failed");
        }
      });
      child.on("exit", () => {
        exited = true;
      });
      child.on("close", (exitCode, signal) => {
        exited = true;
        if (settled || ending) {
          return;
        }
        const parsed = parseCommandOutput(chunks, exitCode, signal);
        if (!parsed.ok) {
          fail(parsed.code, parsed.details);
          return;
        }
        settled = true;
        clock.clearTimeout(timer);
        resolve(parsed.value);
      });
    });
    return { promise, stop: () => stop() };
  }

  return function start(command: readonly string[], label?: string): CommandAttempt {
    if (typeof cwd === "string") {
      return runInDir(command, label, cwd);
    }
    let stopped = false;
    let attempt: CommandAttempt | undefined;
    const promise = Promise.resolve()
      .then(() => cwd())
      .then(
        (dir) => {
          if (stopped) {
            throw new SecretCommandError("secret-command-closed", { label });
          }
          attempt = runInDir(command, label, dir);
          return attempt.promise;
        },
        () => {
          throw new SecretCommandError(
            stopped ? "secret-command-closed" : "secret-command-spawn-failed",
            { label },
          );
        },
      );
    return {
      promise,
      stop: () => {
        stopped = true;
        attempt?.stop();
      },
    };
  };
}
