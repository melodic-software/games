import { type EffectiveSettings, effectiveSettings, writeSettings } from "../config/defaults.ts";
import type { EnvironmentBinding } from "../config/types.ts";
import { OutcomeError } from "../policy/outcomes.ts";
import { createPoolRegistry } from "./pool-registry.ts";
import type {
  DriverConnection,
  DriverPort,
  IdentityPort,
  PoolClock,
  PoolLogFields,
  PoolRegistry,
  SessionRole,
} from "./pool-types.ts";
import {
  APP_NAME,
  classifySessionError,
  errorFields,
  guardBatch,
  StaleSignIn,
  TRANCOUNT_CHECK,
} from "./session-batches.ts";
import type { StatementEntry, StatementResult } from "./session-collector.ts";
import { type LeaseOpenOptions, openSessionLease, type SessionLease } from "./session-lease.ts";
import { describeError, formatEvent, isServerFrame } from "./session-log.ts";
import {
  type CheckoutOptions,
  runSessionOnce,
  type SessionRunDependencies,
  type SessionRunOptions,
} from "./session-run.ts";

export { APP_NAME, describeError, formatEvent, guardBatch, isServerFrame, TRANCOUNT_CHECK };

export interface SessionOptions {
  readonly registry?: PoolRegistry | undefined;
  readonly driver?: DriverPort | undefined;
  readonly identity: IdentityPort;
  readonly clock: PoolClock;
  readonly role?: SessionRole | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly maxConnections?: number | undefined;
  readonly idleTimeoutMs?: number | undefined;
}

export interface Session {
  run(
    database: string,
    statements: readonly StatementEntry[],
    options?: SessionRunOptions,
  ): Promise<(StatementResult | null)[]>;
  lease(database: string, options?: LeaseOpenOptions): Promise<SessionLease>;
  readonly settings: EffectiveSettings;
  close(): Promise<void>;
}

function buildSettings(
  binding: EnvironmentBinding,
  role: SessionRole,
  maxConnections: number | undefined,
  idleTimeoutMs: number | undefined,
): EffectiveSettings {
  const base = role === "write" ? writeSettings(binding) : effectiveSettings(binding);
  return Object.freeze({
    ...base,
    connection: Object.freeze({
      ...base.connection,
      ...(maxConnections === undefined ? {} : { poolMax: maxConnections }),
      ...(idleTimeoutMs === undefined ? {} : { idleTimeoutMs }),
    }),
  });
}

export function createSession(
  binding: EnvironmentBinding,
  {
    registry,
    driver,
    identity,
    clock,
    role = "read",
    log = () => {},
    maxConnections,
    idleTimeoutMs,
  }: SessionOptions,
): Session {
  const settings = buildSettings(binding, role, maxConnections, idleTimeoutMs);
  const emit = (fields: PoolLogFields): void => log(formatEvent(fields));
  const pools =
    registry ??
    createPoolRegistry({
      driver: driver as DriverPort,
      clock,
      log: emit,
    });
  const environment = binding.environment;
  const auth = binding.auth;
  const impersonate =
    role === "read" && binding.readMode === "impersonated-reader" ? binding.read.reader : undefined;
  const appName = settings.connection.appName ?? APP_NAME;

  const checkout = (
    database: string,
    { signal, startedAt, retried = false, refusalExpected = false }: CheckoutOptions = {},
  ) => {
    const start = startedAt ?? clock.monotonic();
    const deadline = start + settings.limits.wallClockMs;
    return {
      deadline,
      lease: pools.checkout({
        binding,
        role,
        settings,
        identity,
        auth,
        database,
        appName,
        deadline,
        signal,
        retried,
        refusalExpected,
      }),
    };
  };

  const classify = (
    error: unknown,
    context: {
      readonly timedOut: boolean;
      readonly timerMs: number;
      readonly sent: boolean;
      readonly hash?: string | undefined;
    },
  ): Error =>
    classifySessionError(error, {
      environment,
      role,
      requestTimeoutMs: settings.limits.requestTimeoutMs,
      emit,
      ...context,
    });

  const guardSql = (): string =>
    guardBatch(settings.limits.lockTimeoutMs, {
      deadlockPriority: settings.limits.deadlockPriority,
      expect: binding.expect,
    });

  const cancelOn = (connection: DriverConnection, hash?: string) => (): void => {
    try {
      connection.cancel();
    } catch (error) {
      emit({ event: "cancel-failed", environment, role, hash, error });
    }
  };

  const runDeps: SessionRunDependencies = {
    environment,
    role,
    settings,
    clock,
    impersonate,
    emit,
    guardSql,
    cancelOn,
    checkout,
    classify,
  };

  return {
    async run(database, statements, options = {}) {
      const startedAt = options.startedAt ?? clock.monotonic();
      try {
        return await runSessionOnce(runDeps, database, statements, { ...options, startedAt });
      } catch (error) {
        if (!(error instanceof StaleSignIn)) {
          throw error;
        }
        const refetched = await pools.authFailed({ environment, role, auth, identity });
        if (refetched && role === "read" && settings.retry.maxRetries > 0) {
          return runSessionOnce(runDeps, database, statements, { ...options, startedAt }, true);
        }
        const causeMessage = errorFields(error.cause)?.message;
        throw new OutcomeError(
          `${environment}: ${typeof causeMessage === "string" ? causeMessage : "the server refused the sign-in"}`,
          { code: "auth-failed", phase: "execute", environment },
        );
      }
    },
    lease: (database, options) =>
      openSessionLease(
        { environment, role, clock, emit, guardSql, cancelOn, checkout, classify },
        database,
        options,
      ),
    settings,
    close: async () => (registry === undefined ? pools.close() : undefined),
  };
}
