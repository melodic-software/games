import { execFile as nodeExecFile, spawn as nodeSpawn } from "node:child_process";

import {
  allowedEnvTag,
  argvRefusal,
  type CommandResolveOptions,
  type CommandSecretProvider,
  type CommandSecretProviderOptions,
  type CommandSecretRefLike,
  childEnvironment,
  describeCommandRef,
  sha256,
  validateProviderOptions,
  waitForAttempt,
} from "./command-policy.ts";
import {
  type CommandAttempt,
  type CommandSpawnFn,
  createCommandProcessRunner,
  SECRET_COMMAND_CODES,
  SecretCommandError,
  SOFT_EXIT_CODE,
} from "./command-process.ts";

export {
  allowedEnvTag,
  describeCommandRef,
  SECRET_COMMAND_CODES,
  SecretCommandError,
  SOFT_EXIT_CODE,
};

const defaultKill = (pid: number, signal?: NodeJS.Signals | number): boolean =>
  process.kill(pid, signal);
const noop = (): void => {};

const isSoftError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  Boolean((error as { readonly soft?: unknown }).soft);

export function createCommandSecretProvider({
  spawn = nodeSpawn as unknown as CommandSpawnFn,
  execFile = nodeExecFile,
  kill = defaultKill,
  platform = process.platform,
  env = process.env,
  allowedEnv = [],
  cwd,
  timeoutMs,
  maxStdoutBytes,
  clock,
  cache,
  log = noop,
}: CommandSecretProviderOptions = {}): CommandSecretProvider {
  const validated = validateProviderOptions({
    cwd,
    timeoutMs,
    maxStdoutBytes,
    clock,
    allowedEnv,
  });

  const childEnv = childEnvironment(env, validated.allowedEnv, platform);
  const start = createCommandProcessRunner({
    spawn,
    execFile,
    kill,
    platform,
    env,
    childEnv,
    cwd: validated.cwd,
    timeoutMs: validated.timeoutMs,
    maxStdoutBytes: validated.maxStdoutBytes,
    clock: validated.clock,
  });

  const memo = new Map<string, string>();
  const inFlight = new Map<string, CommandAttempt>();
  const pendingWrites = new Set<Promise<void>>();
  const cacheKeys = new Map<string, string>();
  const rejected = new Set<string>();
  let closed = false;

  function track(work: Promise<unknown>): void {
    const settled = work
      .catch(() => {})
      .then(() => undefined)
      .finally(() => {
        pendingWrites.delete(settled);
      });
    pendingWrites.add(settled);
  }

  function fetch(
    ref: CommandSecretRefLike,
    key: string,
    label: string | undefined,
    cacheKey: string,
  ): CommandAttempt {
    const attempt = start(ref.command as readonly string[], label);
    const useCache = Boolean(ref.cacheLastKnownGood) && cache !== undefined;
    if (useCache) {
      cacheKeys.set(key, cacheKey);
    }
    const promise = attempt.promise
      .then(
        (value) => {
          if (useCache && cache !== undefined) {
            rejected.delete(cacheKey);
            track(Promise.resolve().then(() => cache.write(cacheKey, value)));
          }
          if (!closed) {
            memo.set(key, value);
          }
          return value;
        },
        async (error: unknown) => {
          if (
            !useCache ||
            cache === undefined ||
            !isSoftError(error) ||
            closed ||
            rejected.has(cacheKey)
          ) {
            throw error;
          }
          const cached = await Promise.resolve()
            .then(() => cache.read(cacheKey))
            .catch(() => ({ hit: false as const }));
          if (closed || rejected.has(cacheKey)) {
            throw error;
          }
          if (cached?.hit && typeof cached.value === "string") {
            return cached.value;
          }
          throw error;
        },
      )
      .finally(() => inFlight.delete(key));
    promise.catch(() => {});
    const entry: CommandAttempt = { promise, stop: attempt.stop };
    inFlight.set(key, entry);
    return entry;
  }

  return {
    async resolve(
      ref: CommandSecretRefLike | undefined,
      { key, label, signal, cacheKey = key }: CommandResolveOptions = {},
    ): Promise<string> {
      if (closed) {
        throw new SecretCommandError("secret-command-closed", { label });
      }
      const refusal = argvRefusal(ref?.command, platform);
      if (refusal !== undefined) {
        throw new SecretCommandError(refusal, { label });
      }
      if (typeof key !== "string" || key === "") {
        throw new TypeError("resolve needs a key");
      }
      if (signal?.aborted) {
        throw new SecretCommandError("secret-command-abandoned", { label });
      }
      const cached = memo.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const entry =
        inFlight.get(key) ?? fetch(ref as CommandSecretRefLike, key, label, cacheKey ?? key);
      return waitForAttempt(entry.promise, signal, label);
    },

    describe: describeCommandRef,

    invalidate(key: string): void {
      if (!inFlight.has(key)) {
        memo.delete(key);
      }
      const entryKey = cacheKeys.get(key);
      if (entryKey === undefined || cache === undefined) {
        return;
      }
      rejected.add(entryKey);
      const earlier = [...pendingWrites];
      track(
        Promise.allSettled(earlier)
          .then(() => cache.remove(entryKey))
          .catch(() =>
            log({
              event: "last-known-good-not-deleted",
              reason: "cache entry not deleted",
              entry: sha256(entryKey),
            }),
          ),
      );
    },

    async close(): Promise<void> {
      closed = true;
      for (const entry of inFlight.values()) {
        entry.stop();
      }
      memo.clear();
      await Promise.allSettled([...pendingWrites]);
    },
  };
}
