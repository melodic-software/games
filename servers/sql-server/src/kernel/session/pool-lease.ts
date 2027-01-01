import type { PoolClock, PoolEntry, PoolLease, PoolLogFn, PoolState } from "./pool-types.ts";

export interface LeaseLifecycleContext {
  readonly clock: PoolClock;
  readonly log: PoolLogFn;
  readonly isClosed: () => boolean;
  readonly countInFlight: (pool: PoolState, delta: number) => void;
  readonly pump: () => void;
}

export const isEntryExpired = (clock: PoolClock, pool: PoolState, entry: PoolEntry): boolean =>
  clock.monotonic() - entry.openedAt >= pool.settings.connection.maxLifetimeMs;

export function closePoolEntry(
  ctx: Pick<LeaseLifecycleContext, "clock" | "log" | "pump">,
  pool: PoolState,
  entry: PoolEntry,
  reason: string,
): Promise<void> {
  ctx.clock.clearTimeout(entry.idleTimer);
  const at = pool.idle.indexOf(entry);
  if (at >= 0) {
    pool.idle.splice(at, 1);
  }
  if (reason !== "retired" && reason !== "idle") {
    ctx.log({ event: "discard", environment: pool.environment, role: pool.role, reason });
  }
  let closing: Promise<void>;
  try {
    closing = Promise.resolve(entry.connection.close());
  } catch (error) {
    ctx.log({ event: "close-failed", environment: pool.environment, role: pool.role, error });
    closing = Promise.resolve();
  }
  return closing
    .catch((error: unknown) =>
      ctx.log({ event: "close-failed", environment: pool.environment, role: pool.role, error }),
    )
    .finally(() => {
      pool.open -= 1;
      ctx.pump();
    });
}

function discardReason(
  clock: PoolClock,
  pool: PoolState,
  entry: PoolEntry,
  reason: string,
): string {
  if (pool.retired) {
    return "retired";
  }
  if (entry.connection.broken()) {
    return "broken";
  }
  if (isEntryExpired(clock, pool, entry)) {
    return "lifetime";
  }
  return reason;
}

export function createPoolLease(
  ctx: LeaseLifecycleContext,
  pool: PoolState,
  entry: PoolEntry,
): PoolLease {
  let released = false;
  return {
    connection: entry.connection,
    entry,
    fresh: entry.uses === 0,
    release({ reusable, reason = "unclean" } = {}) {
      if (released) {
        return Promise.resolve();
      }
      released = true;
      entry.uses += 1;
      ctx.countInFlight(pool, -1);
      if (
        reusable &&
        !ctx.isClosed() &&
        !pool.retired &&
        !entry.connection.broken() &&
        !isEntryExpired(ctx.clock, pool, entry)
      ) {
        entry.idleTimer = ctx.clock.setTimeout(
          () => void closePoolEntry(ctx, pool, entry, "idle"),
          pool.settings.connection.idleTimeoutMs,
        );
        entry.idleTimer.unref?.();
        pool.idle.push(entry);
        ctx.pump();
        return Promise.resolve();
      }
      return closePoolEntry(ctx, pool, entry, discardReason(ctx.clock, pool, entry, reason));
    },
  };
}
