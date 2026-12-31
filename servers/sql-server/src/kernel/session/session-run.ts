import { OutcomeError } from "../policy/outcomes.ts";
import { CallCancelled } from "./pool-registry.ts";
import { queryHash, sendBatch } from "./session-batches.ts";
import type { CharBound, RunState, StatementEntry, StatementResult } from "./session-collector.ts";
import {
  type CheckoutOptions,
  executeStatement,
  finishSessionChecks,
  handleRunError,
  runImpersonation,
  type SessionRunDependencies,
} from "./session-steps.ts";

export type { CheckoutOptions, SessionRunDependencies };

export interface SessionRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
  readonly holdAfterSend?: boolean | undefined;
  readonly charBound?: CharBound | undefined;
  readonly refusalExpected?: boolean | undefined;
}

export async function runSessionOnce(
  deps: SessionRunDependencies,
  database: string,
  statements: readonly StatementEntry[],
  { signal, startedAt, holdAfterSend = false, charBound, refusalExpected }: SessionRunOptions = {},
  retried = false,
): Promise<(StatementResult | null)[]> {
  const { environment, role, settings, clock, emit, guardSql, cancelOn, checkout } = deps;
  const hash = queryHash(
    statements.map((statement) => statement.sql ?? statement.hashText ?? "").join("\n"),
  );
  const { deadline, lease: pending } = checkout(database, {
    signal,
    startedAt,
    retried,
    refusalExpected,
  });
  const lease = await pending.catch((error: unknown) => {
    if (error instanceof CallCancelled) {
      emit({ event: "cancelled", environment, role, phase: "before-send", hash });
    } else if (error instanceof OutcomeError) {
      emit({ event: error.code, environment, role, phase: error.phase, hash });
    }
    throw error;
  });
  const { connection } = lease;
  const state: RunState = {
    timedOut: false,
    cancelled: false,
    sent: false,
    capped: false,
    statement: undefined,
    rowError: undefined,
  };
  const timerMs = Math.max(
    0,
    Math.min(settings.limits.requestTimeoutMs, deadline - clock.monotonic()),
  );
  const cancel = cancelOn(connection, hash);
  const timer = clock.setTimeout(() => {
    if (!state.capped) {
      state.timedOut = true;
      cancel();
    }
  }, timerMs);
  const onAbort = (): void => {
    if (holdAfterSend && state.sent) {
      emit({ event: "cancelled", environment, role, held: "sent", hash });
      return;
    }
    state.cancelled = true;
    cancel();
  };
  if (signal?.aborted) {
    onAbort();
  } else {
    signal?.addEventListener("abort", onAbort, { once: true });
  }
  let reusable = false;
  let reason = "unclean";
  try {
    if (state.cancelled) {
      throw new CallCancelled();
    }
    await sendBatch(connection, guardSql(), {
      onRow: (values) => {
        lease.entry.engineEdition ??= values[0];
      },
    });
    const cookie = await runImpersonation(deps, connection);
    const results: (StatementResult | null)[] = [];
    for (const [index, entry] of statements.entries()) {
      const result = await executeStatement(deps, connection, entry, results, {
        index,
        state,
        charBound,
        cancel,
      });
      if (result?.truncated) {
        reason = "truncated";
        return results;
      }
    }
    ({ reusable, reason } = await finishSessionChecks(deps, connection, database, cookie, {
      state,
      hash,
    }));
    return results;
  } catch (error) {
    const handled = handleRunError(deps, error, lease, state, { timerMs, hash });
    reason = handled.reason;
    throw handled.errorToThrow;
  } finally {
    clock.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    lease
      .release({ reusable, reason })
      .catch((error: unknown) => emit({ event: "release-failed", environment, role, error }));
  }
}
