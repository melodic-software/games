import { OutcomeError } from "../policy/outcomes.ts";
import {
  CallCancelled,
  type PoolClock,
  type PoolGrant,
  type PoolState,
  type PoolWaiter,
  retiredError,
} from "./pool-types.ts";

export interface PoolWaitContext {
  readonly deadline: number;
  readonly signal?: AbortSignal | undefined;
  readonly environment: string;
}

export interface WaiterQueue {
  has(pool: PoolState): boolean;
  count(pool: PoolState): number;
  enqueue(pool: PoolState, target: string, context: PoolWaitContext): Promise<PoolGrant>;
  dispatch(
    tryGrant: (pool: PoolState, target: string) => PoolGrant | undefined,
    admit: (pool: PoolState, grant: PoolGrant) => PoolGrant,
  ): void;
  rejectForPools(retiring: readonly PoolState[], environment: string): void;
  rejectAllShuttingDown(): void;
}

export function createWaiterQueue(clock: PoolClock): WaiterQueue {
  const waiters: PoolWaiter[] = [];

  return {
    has: (pool) => waiters.some((waiter) => waiter.pool === pool),

    count: (pool) => waiters.filter((waiter) => waiter.pool === pool).length,

    enqueue(pool, target, context) {
      const { deadline, signal, environment } = context;
      const queued = waiters.filter((waiter) => waiter.pool === pool).length;
      const { maxQueue } = pool.settings.limits;
      if (maxQueue !== undefined && queued >= maxQueue) {
        return Promise.reject(
          new OutcomeError(
            `${environment}: ${queued} calls already wait for a connection, the limits.maxQueue cap`,
            { code: "busy", phase: "queue", environment },
          ),
        );
      }
      return new Promise<PoolGrant>((resolve, reject) => {
        let done = false;
        const waiter: PoolWaiter = { pool, target, resolve, reject, settle: () => {} };
        const leave = (): void => {
          const at = waiters.indexOf(waiter);
          if (at >= 0) {
            waiters.splice(at, 1);
          }
        };
        waiter.settle = (action) => {
          if (done) {
            return;
          }
          done = true;
          clock.clearTimeout(waiter.timer);
          if (waiter.onAbort !== undefined) {
            signal?.removeEventListener("abort", waiter.onAbort);
          }
          action();
        };
        waiter.timer = clock.setTimeout(
          () => {
            leave();
            waiter.settle(() =>
              reject(
                new OutcomeError(
                  `${environment}: every connection the environment allows stayed in use for the whole time budget`,
                  { code: "busy", phase: "queue", environment },
                ),
              ),
            );
          },
          Math.max(0, deadline - clock.monotonic()),
        );
        waiter.onAbort = () => {
          leave();
          waiter.settle(() => reject(new CallCancelled()));
        };
        signal?.addEventListener("abort", waiter.onAbort, { once: true });
        waiters.push(waiter);
      });
    },

    dispatch(tryGrant, admit) {
      const seen = new Set<PoolState>();
      for (const waiter of [...waiters]) {
        if (seen.has(waiter.pool)) {
          continue;
        }
        seen.add(waiter.pool);
        const grant = tryGrant(waiter.pool, waiter.target);
        if (grant !== undefined) {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.settle(() => waiter.resolve(admit(waiter.pool, grant)));
        }
      }
    },

    rejectForPools(retiring, environment) {
      for (const waiter of waiters.filter((candidate) => retiring.includes(candidate.pool))) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.settle(() => waiter.reject(retiredError(environment)));
      }
    },

    rejectAllShuttingDown() {
      for (const waiter of waiters.splice(0)) {
        waiter.settle(() =>
          waiter.reject(
            new OutcomeError("the server is shutting down", {
              code: "unreachable",
              phase: "queue",
            }),
          ),
        );
      }
    },
  };
}
