import { toJson } from "../policy/values.ts";
import type {
  DriverConnection,
  PoolClock,
  PoolLease,
  PoolLogFn,
  SessionRole,
} from "./pool-types.ts";
import { sendBatch, withTimedOut } from "./session-batches.ts";

interface LeasedRequestOptions {
  readonly onColumns?: ((columns: readonly string[]) => void) | undefined;
  readonly onRow?: ((values: unknown[]) => void) | undefined;
  readonly statement?: boolean | undefined;
  readonly params?: Readonly<Record<string, unknown>> | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface SessionLease {
  sent(): boolean;
  request(sql: string, options?: LeasedRequestOptions): Promise<void>;
  abort(): Promise<void>;
  release(): Promise<void>;
}

export interface LeaseOpenOptions {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
}

export interface LeaseDependencies {
  readonly environment: string;
  readonly role: SessionRole;
  readonly clock: PoolClock;
  readonly emit: PoolLogFn;
  readonly guardSql: () => string;
  readonly cancelOn: (connection: DriverConnection, hash?: string) => () => void;
  readonly checkout: (
    database: string,
    options?: LeaseOpenOptions,
  ) => { readonly deadline: number; readonly lease: Promise<PoolLease> };
  readonly classify: (
    error: unknown,
    context: { readonly timedOut: boolean; readonly timerMs: number; readonly sent: boolean },
  ) => Error;
}

async function runLeasedRequest(
  clock: PoolClock,
  connection: DriverConnection,
  cancel: () => void,
  sql: string,
  options: LeasedRequestOptions = {},
): Promise<void> {
  const { onColumns, onRow, statement, params, timeoutMs } = options;
  let timedOut = false;
  const timer =
    timeoutMs === undefined
      ? undefined
      : clock.setTimeout(
          () => {
            timedOut = true;
            cancel();
          },
          Math.max(0, timeoutMs),
        );
  try {
    await sendBatch(connection, sql, {
      onColumns,
      onRow: onRow === undefined ? undefined : (values) => onRow(values.map(toJson)),
      statement,
      params,
    });
  } catch (error) {
    throw timedOut ? withTimedOut(error) : error;
  } finally {
    if (timer !== undefined) {
      clock.clearTimeout(timer);
    }
  }
  if (timedOut) {
    throw withTimedOut(new Error("the request ran past its time limit and was cancelled"));
  }
}

export async function openSessionLease(
  deps: LeaseDependencies,
  database: string,
  { signal, startedAt }: LeaseOpenOptions = {},
): Promise<SessionLease> {
  const { environment, role, clock, emit, guardSql, cancelOn, checkout, classify } = deps;
  const { deadline, lease: pending } = checkout(database, { signal, startedAt });
  const held = await pending;
  const { connection } = held;
  let sent = false;
  let ended = false;
  const cancel = cancelOn(connection);
  const onAbort = (): void => {
    if (ended) {
      return;
    }
    cancel();
    void end();
  };
  const end = (): Promise<void> => {
    if (ended) {
      return Promise.resolve();
    }
    ended = true;
    signal?.removeEventListener("abort", onAbort);
    return held.release({ reusable: false, reason: "lease-ended" });
  };
  if (signal?.aborted) {
    onAbort();
  } else {
    signal?.addEventListener("abort", onAbort, { once: true });
  }
  const guardBudgetMs = Math.max(0, deadline - clock.monotonic());
  try {
    await runLeasedRequest(clock, connection, cancel, guardSql(), { timeoutMs: guardBudgetMs });
  } catch (error) {
    await end();
    const timedOut =
      error instanceof Error &&
      Boolean((error as Error & { readonly timedOut?: unknown }).timedOut);
    if (timedOut) {
      emit({ event: "timeout", environment, role, phase: "execute" });
    }
    throw classify(error, { timedOut, timerMs: guardBudgetMs, sent: false });
  }
  return {
    sent: () => sent,
    async request(sql, options = {}) {
      if (ended) {
        throw new Error("the lease has ended");
      }
      sent = true;
      await runLeasedRequest(clock, connection, cancel, sql, options);
    },
    abort() {
      cancel();
      return end();
    },
    release: end,
  };
}
