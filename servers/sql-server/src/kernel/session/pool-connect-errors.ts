import type { EffectiveSettings } from "../config/defaults.ts";
import { type OutcomeCode, OutcomeError } from "../policy/outcomes.ts";
import { ToolInputError } from "../policy/refusals.ts";
import { type BreakerTracker, within } from "./pool-breaker.ts";
import {
  CallCancelled,
  type DriverTarget,
  type PoolCheckoutRequest,
  type PoolClock,
} from "./pool-types.ts";
import { TRANSIENT_ERRORS } from "./transient-errors.ts";

const THROTTLED = 40501;
const THROTTLED_FLOOR_MS = 10_000;
const JITTER = 0.2;

const DATABASE_REFUSALS: ReadonlySet<number> = new Set([4060, 40613]);

export interface ConnectErrorShape {
  readonly kind?: unknown;
  readonly number?: unknown;
  readonly transient?: unknown;
  readonly message?: unknown;
  readonly closed?: Promise<unknown> | undefined;
  closing?: Promise<unknown> | undefined;
}

export const errorShape = (error: unknown): ConnectErrorShape | undefined =>
  typeof error === "object" && error !== null ? (error as ConnectErrorShape) : undefined;

export const getErrorClosing = (error: unknown): Promise<unknown> | undefined =>
  errorShape(error)?.closing;

export const setErrorClosing = (error: unknown, closing: Promise<unknown> | undefined): void => {
  const shape = errorShape(error);
  if (shape !== undefined) {
    shape.closing = closing;
  }
};

function connectCode(error: unknown): OutcomeCode {
  const shape = errorShape(error);
  if (shape?.kind === "tls" || shape?.kind === "timeout") {
    return shape.kind;
  }
  if (shape?.kind !== "login") {
    return "unreachable";
  }
  const num = typeof shape.number === "number" ? shape.number : Number.NaN;
  if (DATABASE_REFUSALS.has(num)) {
    return "database-unavailable";
  }
  return TRANSIENT_ERRORS.has(num) ? "unreachable" : "auth-failed";
}

export function connectOutcome(error: unknown, environment: string): Error {
  if (
    error instanceof OutcomeError ||
    error instanceof CallCancelled ||
    error instanceof ToolInputError
  ) {
    return error;
  }
  const shape = errorShape(error);
  const message = `${environment}: ${typeof shape?.message === "string" ? shape.message : "the connection failed"}`;
  if (shape?.kind === "config") {
    return new ToolInputError(message, { code: "config-invalid", environment });
  }
  return new OutcomeError(message, {
    code: connectCode(error),
    phase: "connect",
    environment,
    cause: error,
  });
}

export const isTransientConnectError = (error: unknown): boolean => {
  const shape = errorShape(error);
  return (
    Boolean(shape?.transient) ||
    (shape?.kind === "login" &&
      typeof shape.number === "number" &&
      TRANSIENT_ERRORS.has(shape.number))
  );
};

const countsForBreaker = (error: unknown): boolean =>
  error instanceof OutcomeError &&
  (error.code === "unreachable" || (error.code === "timeout" && error.phase === "connect"));

export function retryDelayMs(
  raw: unknown,
  settings: EffectiveSettings,
  random: () => number,
): number {
  const floor =
    errorShape(raw)?.number === THROTTLED
      ? Math.max(settings.retry.baseDelayMs, THROTTLED_FLOOR_MS)
      : settings.retry.baseDelayMs;
  return Math.min(floor + floor * JITTER * random(), settings.retry.maxDelayMs);
}

export function buildDriverTarget(
  request: PoolCheckoutRequest,
  authentication: unknown,
  connectTimeoutMs: number,
): DriverTarget {
  const { binding, settings, database, appName } = request;
  const [rawServer, instanceName] = binding.server.split("\\");
  const server = rawServer ?? binding.server;
  return {
    server,
    ...(binding.port === undefined
      ? instanceName === undefined
        ? {}
        : { instanceName }
      : { port: binding.port }),
    database,
    appName,
    authentication,
    tls: {
      encrypt: settings.connection.encrypt,
      trustServerCertificate: Boolean(settings.connection.trustServerCertificate),
      ...(settings.connection.hostNameInCertificate === undefined
        ? {}
        : { hostNameInCertificate: settings.connection.hostNameInCertificate }),
      ...(settings.connection.caFile === undefined ? {} : { caFile: settings.connection.caFile }),
    },
    connectTimeoutMs,
  };
}

export function signInForRequest(
  clock: PoolClock,
  breaker: BreakerTracker,
  request: PoolCheckoutRequest,
  trial: boolean,
): Promise<unknown> {
  const { binding, settings, role, deadline, signal, identity, auth } = request;
  const environment = binding.environment;
  return within(
    clock,
    () =>
      identity.authFor(environment, auth, {
        role,
        signal,
        server: binding.server,
        port: binding.port,
      }),
    { deadline, phase: "secret", environment, signal },
  ).catch((error: unknown) => {
    breaker.clearTrial(environment, settings, trial);
    if (error instanceof OutcomeError || error instanceof CallCancelled) {
      throw error;
    }
    throw new OutcomeError(
      error instanceof Error ? error.message : `${environment}: the identity provider failed`,
      { code: "auth-failed", phase: "secret", environment },
    );
  });
}

export function finalizeConnectFailure(
  breaker: BreakerTracker,
  raw: unknown,
  error: Error,
  context: {
    readonly environment: string;
    readonly settings: EffectiveSettings;
    readonly trial: boolean;
    readonly refused: boolean;
  },
): void {
  const shape = errorShape(raw);
  const databaseRefusal =
    shape?.kind === "login" &&
    typeof shape.number === "number" &&
    DATABASE_REFUSALS.has(shape.number);
  if (context.refused || databaseRefusal) {
    breaker.clearTrial(context.environment, context.settings, context.trial);
    return;
  }
  breaker.record(
    context.environment,
    context.settings,
    context.trial,
    countsForBreaker(error) ? "failure" : "reachable",
  );
}
