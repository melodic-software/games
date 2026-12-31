import { createHash } from "node:crypto";
import path from "node:path";

import { compareCodeUnits } from "../../kernel/policy/values.ts";
import { isRootedWindowsPath } from "../../kernel/session/path-guard.ts";
import { type SecretCommandCode, SecretCommandError } from "./command-error.ts";
import type {
  CommandClock,
  CommandExecFileFn,
  CommandKillFn,
  CommandSpawnFn,
  CommandWorkingDir,
} from "./command-process.ts";

const BASE_ENV_NAMES = [
  "PATH",
  "PATHEXT",
  "SystemRoot",
  "SystemDrive",
  "windir",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "HOMEDRIVE",
  "HOMEPATH",
  "USERNAME",
  "HOME",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "LANG",
];

export interface CommandSecretRefLike {
  readonly command?: readonly string[] | undefined;
  readonly cacheLastKnownGood?: boolean | undefined;
}

export interface CommandRefDescription {
  readonly kind: "command";
  readonly argumentCount: number;
  readonly cacheLastKnownGood: boolean;
}

interface CommandSecretCache {
  read(key: string):
    | Promise<{ readonly hit: boolean; readonly value?: string }>
    | {
        readonly hit: boolean;
        readonly value?: string;
      };
  write(key: string, value: string): Promise<void> | void;
  remove(key: string): Promise<void> | void;
}

export interface CommandSecretProviderOptions {
  readonly spawn?: CommandSpawnFn | undefined;
  readonly execFile?: CommandExecFileFn | undefined;
  readonly kill?: CommandKillFn | undefined;
  readonly platform?: NodeJS.Platform | string | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly allowedEnv?: readonly string[] | undefined;
  readonly cwd?: CommandWorkingDir | undefined;
  readonly timeoutMs?: number | undefined;
  readonly maxStdoutBytes?: number | undefined;
  readonly clock?: CommandClock | undefined;
  readonly cache?: CommandSecretCache | undefined;
  readonly log?: ((event: Readonly<Record<string, unknown>>) => void) | undefined;
}

export interface CommandResolveOptions {
  readonly key?: string;
  readonly label?: string;
  readonly signal?: AbortSignal | undefined;
  readonly cacheKey?: string;
}

export interface CommandSecretProvider {
  resolve(ref: CommandSecretRefLike | undefined, options?: CommandResolveOptions): Promise<string>;
  describe(ref: CommandSecretRefLike | undefined): CommandRefDescription;
  invalidate(key: string): void;
  close(): Promise<void>;
}

export const sha256 = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex");

function required<T>(value: T, name: string, valid: (candidate: T) => boolean): T {
  if (!valid(value)) {
    throw new TypeError(`createCommandSecretProvider needs ${name}`);
  }
  return value;
}

const isBatch = (target: string): boolean =>
  target.slice(path.win32.parse(target).root.length).includes(":") ||
  /\.(bat|cmd)$/i.test(target.replace(/[. ]+$/, ""));

export function argvRefusal(
  command: unknown,
  platform: NodeJS.Platform | string,
): SecretCommandCode | undefined {
  if (!Array.isArray(command) || command.length === 0) {
    return "secret-command-invalid";
  }
  if (!command.every((element) => typeof element === "string" && element !== "")) {
    return "secret-command-invalid";
  }
  const [target] = command as string[];
  if (target === undefined) {
    return "secret-command-invalid";
  }
  if (platform === "win32") {
    if (!isRootedWindowsPath(target)) {
      return "secret-command-relative";
    }
    if (isBatch(target)) {
      return "secret-command-batch";
    }
    return undefined;
  }
  return path.posix.isAbsolute(target) ? undefined : "secret-command-relative";
}

const foldFor = (platform: NodeJS.Platform | string): ((name: string) => string) =>
  platform === "win32" ? (name) => name.toUpperCase() : (name) => name;

export function childEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  allowedEnv: readonly string[],
  platform: NodeJS.Platform | string,
): Record<string, string> {
  const fold = foldFor(platform);
  const allowed = new Set([...BASE_ENV_NAMES, ...allowedEnv].map(fold));
  const childEnv: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (typeof value === "string" && allowed.has(fold(name))) {
      childEnv[name] = value;
    }
  }
  return childEnv;
}

export function allowedEnvTag(
  env: Readonly<Record<string, string | undefined>>,
  allowedEnv: readonly string[],
  platform: NodeJS.Platform | string,
): [string[], string] {
  const childEnv = childEnvironment(env, allowedEnv, platform);
  const fold = foldFor(platform);
  const names = [...allowedEnv].sort(compareCodeUnits);
  const values = names.map(
    (name) => Object.entries(childEnv).find(([key]) => fold(key) === fold(name))?.[1] ?? null,
  );
  return [names, sha256(JSON.stringify(values))];
}

export function describeCommandRef(ref: CommandSecretRefLike | undefined): CommandRefDescription {
  const command = Array.isArray(ref?.command) ? ref.command : [];
  return {
    kind: "command",
    argumentCount: Math.max(command.length - 1, 0),
    cacheLastKnownGood: Boolean(ref?.cacheLastKnownGood),
  };
}

export interface ValidatedProviderOptions {
  readonly cwd: CommandWorkingDir;
  readonly timeoutMs: number;
  readonly maxStdoutBytes: number;
  readonly clock: CommandClock;
  readonly allowedEnv: readonly string[];
}

export function validateProviderOptions(
  options: Pick<
    CommandSecretProviderOptions,
    "cwd" | "timeoutMs" | "maxStdoutBytes" | "clock" | "allowedEnv"
  >,
): ValidatedProviderOptions {
  const cwd = required(
    options.cwd,
    "cwd, a working directory outside the project, or a function preparing one",
    (value) => (typeof value === "string" && value !== "") || typeof value === "function",
  ) as CommandWorkingDir;
  const timeoutMs = required(
    options.timeoutMs,
    "timeoutMs, a positive number",
    (value) => typeof value === "number" && value > 0,
  ) as number;
  const maxStdoutBytes = required(
    options.maxStdoutBytes,
    "maxStdoutBytes, a positive integer",
    (value) => Number.isSafeInteger(value) && (value as number) > 0,
  ) as number;
  const clock = required(
    options.clock,
    "clock, with setTimeout and clearTimeout",
    (value) => typeof value?.setTimeout === "function" && typeof value?.clearTimeout === "function",
  ) as CommandClock;
  const allowedEnv = required(
    options.allowedEnv,
    "allowedEnv, a list of names",
    (value) => Array.isArray(value) && value.every((name) => typeof name === "string"),
  ) as readonly string[];
  return { cwd, timeoutMs, maxStdoutBytes, clock, allowedEnv };
}

export function waitForAttempt(
  promise: Promise<string>,
  signal: AbortSignal | undefined,
  label: string | undefined,
): Promise<string> {
  if (signal === undefined) {
    return promise;
  }
  return new Promise<string>((resolve, reject) => {
    const abandon = (): void =>
      reject(new SecretCommandError("secret-command-abandoned", { label }));
    signal.addEventListener("abort", abandon, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", abandon);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abandon);
        reject(error);
      },
    );
  });
}
