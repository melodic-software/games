import type { EffectiveSettings } from "../config/defaults.ts";
import { OutcomeError } from "../policy/outcomes.ts";
import { CallCancelled } from "./pool-registry.ts";
import type {
  DriverConnection,
  PoolClock,
  PoolLease,
  PoolLogFn,
  SessionRole,
} from "./pool-types.ts";
import {
  errorFields,
  impersonateBatch,
  readScalar,
  refusedSignIn,
  revertBatch,
  StaleSignIn,
  sendBatch,
  TRANCOUNT_CHECK,
} from "./session-batches.ts";
import {
  type CharBound,
  makeStatementCollector,
  type ResolvedStatement,
  type RunState,
  type StatementCollector,
  type StatementEntry,
  type StatementResult,
} from "./session-collector.ts";
import type { LeaseOpenOptions } from "./session-lease.ts";

export interface CheckoutOptions extends LeaseOpenOptions {
  readonly retried?: boolean | undefined;
  readonly refusalExpected?: boolean | undefined;
}

export interface SessionRunDependencies {
  readonly environment: string;
  readonly role: SessionRole;
  readonly settings: EffectiveSettings;
  readonly clock: PoolClock;
  readonly impersonate: string | undefined;
  readonly emit: PoolLogFn;
  readonly guardSql: () => string;
  readonly cancelOn: (connection: DriverConnection, hash?: string) => () => void;
  readonly checkout: (
    database: string,
    options?: CheckoutOptions,
  ) => { readonly deadline: number; readonly lease: Promise<PoolLease> };
  readonly classify: (
    error: unknown,
    context: {
      readonly timedOut: boolean;
      readonly timerMs: number;
      readonly sent: boolean;
      readonly hash?: string | undefined;
    },
  ) => Error;
}

async function sendCollectedStatement(
  connection: DriverConnection,
  resolved: ResolvedStatement,
  collector: StatementCollector,
  state: RunState,
): Promise<StatementResult> {
  const { sql, params, batch = false } = resolved;
  const { result, onColumns, onRow } = collector;
  try {
    await sendBatch(connection, sql, { statement: !batch, params, onColumns, onRow });
  } catch (error) {
    if (state.rowError) {
      throw state.rowError;
    }
    const expectedCancel =
      result.truncated &&
      !state.timedOut &&
      !state.cancelled &&
      errorFields(error)?.kind === "cancel";
    if (!expectedCancel) {
      throw error;
    }
  }
  if (state.rowError) {
    throw state.rowError;
  }
  return result;
}

async function resetImpersonatedConnection(connection: DriverConnection): Promise<boolean> {
  try {
    await connection.reset();
    return true;
  } catch {
    return false;
  }
}

export async function runImpersonation(
  deps: Pick<SessionRunDependencies, "environment" | "impersonate">,
  connection: DriverConnection,
): Promise<string | undefined> {
  if (deps.impersonate === undefined) {
    return undefined;
  }
  const cookie = await readScalar(connection, impersonateBatch(deps.impersonate));
  if (typeof cookie !== "string" || !/^0x[0-9a-f]+$/i.test(cookie)) {
    throw new OutcomeError(`${deps.environment}: the server returned no impersonation cookie`, {
      code: "internal",
      environment: deps.environment,
    });
  }
  return cookie;
}

export async function executeStatement(
  deps: SessionRunDependencies,
  connection: DriverConnection,
  entry: StatementEntry,
  results: (StatementResult | null)[],
  context: {
    readonly index: number;
    readonly state: RunState;
    readonly charBound?: CharBound | undefined;
    readonly cancel: () => void;
  },
): Promise<StatementResult | undefined> {
  const resolved = "resolve" in entry ? await entry.resolve(results) : entry;
  if (resolved === null || resolved === undefined) {
    results.push(null);
    return undefined;
  }
  const { trackSent = true } = resolved;
  const { state, index } = context;
  const collector = makeStatementCollector(resolved, {
    ...context,
    rowCap: deps.settings.limits.rowCap,
    environment: deps.environment,
  });
  results.push(collector.result);
  if (trackSent) {
    state.sent = true;
  }
  state.statement = index;
  return sendCollectedStatement(connection, resolved, collector, state);
}

export async function finishSessionChecks(
  deps: SessionRunDependencies,
  connection: DriverConnection,
  database: string,
  cookie: string | undefined,
  context: { readonly state: RunState; readonly hash: string },
): Promise<{ readonly reusable: boolean; readonly reason: string }> {
  if (cookie !== undefined) {
    const reverted = await readScalar(connection, revertBatch(database, cookie));
    if (reverted !== 1) {
      deps.emit({
        event: "impersonation-not-reverted",
        environment: deps.environment,
        role: deps.role,
        hash: context.hash,
      });
      return { reusable: false, reason: "revert-failed" };
    }
  }
  const trancount = await readScalar(connection, TRANCOUNT_CHECK);
  if (trancount !== 0 || context.state.timedOut || context.state.cancelled) {
    return { reusable: false, reason: trancount === 0 ? "interrupted" : "open-transaction" };
  }
  if (cookie !== undefined && !(await resetImpersonatedConnection(connection))) {
    return { reusable: false, reason: "reset-failed" };
  }
  return { reusable: true, reason: "unclean" };
}

export function handleRunError(
  deps: SessionRunDependencies,
  error: unknown,
  lease: PoolLease,
  state: RunState,
  context: { readonly timerMs: number; readonly hash: string },
): { readonly reason: string; readonly errorToThrow: Error } {
  const { timerMs, hash } = context;
  const { environment, role, emit, classify } = deps;
  if (state.cancelled) {
    emit({ event: "cancelled", environment, role, hash });
    return { reason: "cancelled", errorToThrow: new CallCancelled() };
  }
  if (refusedSignIn(error) && !lease.fresh && !state.sent && !state.timedOut) {
    emit({ event: "auth-failed", environment, role, phase: "execute", hash });
    return { reason: "auth-failed", errorToThrow: new StaleSignIn(error) };
  }
  const outcome = classify(error, { timedOut: state.timedOut, timerMs, sent: state.sent, hash });
  if (state.sent && !Object.isFrozen(outcome)) {
    (outcome as Error & { statement?: number | undefined }).statement = state.statement;
  }
  const outcomeCode = errorFields(outcome)?.outcome;
  const reason = state.timedOut ? "timeout" : (outcomeCode ?? "error");
  if (state.timedOut) {
    emit({ event: "timeout", environment, role, phase: "execute", hash });
  } else if (outcomeCode === "server-error") {
    emit({
      event: "statement-failed",
      environment,
      role,
      hash,
      number: errorFields(error)?.number,
    });
  }
  return { reason, errorToThrow: outcome };
}
