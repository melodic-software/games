import type { EffectiveSettings } from "../config/defaults.ts";
import type { EnvironmentBinding, ProcessLimitsConfig } from "../config/types.ts";
import { closePoolEntry, createPoolLease, isEntryExpired } from "./pool-lease.ts";
import {
  hostKey,
  type PoolClock,
  type PoolEntry,
  type PoolGrant,
  type PoolLease,
  type PoolLogFn,
  type PoolState,
  type PoolStats,
  roleKey,
  type SessionRole,
} from "./pool-types.ts";
import { createWaiterQueue, type PoolWaitContext } from "./pool-waiters.ts";

export interface PoolSlotsOptions {
  readonly clock: PoolClock;
  readonly log: PoolLogFn;
  readonly limits: ProcessLimitsConfig;
  readonly isClosed: () => boolean;
}

export interface PoolSlots {
  poolFor(
    key: string,
    binding: EnvironmentBinding,
    role: SessionRole,
    settings: EffectiveSettings,
  ): PoolState;
  getPool(key: string): PoolState | undefined;
  hasWaiters(pool: PoolState): boolean;
  tryGrant(pool: PoolState, target: string): PoolGrant | undefined;
  admit(pool: PoolState, grant: PoolGrant): PoolGrant;
  wait(pool: PoolState, target: string, context: PoolWaitContext): Promise<PoolGrant>;
  countInFlight(pool: PoolState, delta: number): void;
  pump(): void;
  lease(pool: PoolState, entry: PoolEntry): PoolLease;
  closeIdle(pool: PoolState, reason: string): Promise<void>[];
  retirePools(
    environment: string,
    role: SessionRole,
    replace: boolean,
    retiredRoles: ReadonlySet<string>,
  ): Promise<void>;
  stats(): PoolStats;
  closeAll(): Promise<void>;
}

export function createPoolSlots({ clock, log, limits, isClosed }: PoolSlotsOptions): PoolSlots {
  const pools = new Map<string, PoolState>();
  const waiters = createWaiterQueue(clock);
  const inFlightByHost = new Map<string, number>();
  const inFlightByEnvironment = new Map<string, number>();
  const replaced = new Set<PoolState>();

  const heldPools = (): number =>
    [...pools.values(), ...replaced].filter((pool) => pool.open > 0).length;

  function poolFor(
    key: string,
    binding: EnvironmentBinding,
    role: SessionRole,
    settings: EffectiveSettings,
  ): PoolState {
    let pool = pools.get(key);
    if (pool === undefined) {
      pool = {
        key,
        environment: binding.environment,
        role,
        roles: new Set(),
        settings,
        host: hostKey(binding),
        open: 0,
        idle: [],
        retired: false,
        closing: 0,
      };
      pools.set(key, pool);
    }
    pool.roles.add(role);
    return pool;
  }

  function countInFlight(pool: PoolState, delta: number): void {
    inFlightByHost.set(pool.host, (inFlightByHost.get(pool.host) ?? 0) + delta);
    inFlightByEnvironment.set(
      pool.environment,
      (inFlightByEnvironment.get(pool.environment) ?? 0) + delta,
    );
  }

  function pump(): void {
    for (const pool of replaced) {
      if (pool.open === 0) {
        replaced.delete(pool);
      }
    }
    waiters.dispatch(tryGrant, admit);
  }

  const lifecycle = { clock, log, isClosed, countInFlight, pump };

  const closeIdle = (pool: PoolState, reason: string): Promise<void>[] =>
    [...pool.idle].map((entry) => closePoolEntry(lifecycle, pool, entry, reason));

  function takeIdle(pool: PoolState, target: string): PoolEntry | undefined {
    for (const entry of [...pool.idle]) {
      if (entry.connection.broken()) {
        void closePoolEntry(lifecycle, pool, entry, "broken");
      } else if (isEntryExpired(clock, pool, entry)) {
        void closePoolEntry(lifecycle, pool, entry, "lifetime");
      }
    }
    const at = pool.idle.findIndex((entry) => entry.target === target);
    if (at < 0) {
      return undefined;
    }
    const [entry] = pool.idle.splice(at, 1);
    if (entry === undefined) {
      return undefined;
    }
    clock.clearTimeout(entry.idleTimer);
    return entry;
  }

  function inFlightAllows(pool: PoolState): boolean {
    const own = pool.settings.limits.maxInFlight;
    if (own !== undefined) {
      return (inFlightByEnvironment.get(pool.environment) ?? 0) < own;
    }
    return (
      limits.maxInFlightPerHost === undefined ||
      (inFlightByHost.get(pool.host) ?? 0) < limits.maxInFlightPerHost
    );
  }

  function freeAPool(): void {
    const idleOnly = [...pools.values()].find(
      (pool) => pool.open > 0 && pool.idle.length === pool.open,
    );
    if (idleOnly !== undefined) {
      void Promise.all(closeIdle(idleOnly, "pool-cap"));
    }
  }

  function tryGrant(pool: PoolState, target: string): PoolGrant | undefined {
    if (!inFlightAllows(pool)) {
      return undefined;
    }
    const entry = takeIdle(pool, target);
    if (entry !== undefined) {
      return { entry };
    }
    const poolCapReached =
      limits.maxPools !== undefined && pool.open === 0 && heldPools() >= limits.maxPools;
    if (pool.open < pool.settings.connection.poolMax && !poolCapReached) {
      pool.open += 1;
      return { slot: true };
    }
    const evictable = pool.idle[0];
    if (pool.open >= pool.settings.connection.poolMax && evictable !== undefined) {
      void closePoolEntry(lifecycle, pool, evictable, "evicted");
    } else if (poolCapReached) {
      freeAPool();
    }
    return undefined;
  }

  function admit(pool: PoolState, grant: PoolGrant): PoolGrant {
    countInFlight(pool, 1);
    return grant;
  }

  function retirePools(
    environment: string,
    role: SessionRole,
    replace: boolean,
    retiredRoles: ReadonlySet<string>,
  ): Promise<void> {
    const retiring = [...pools.values()].filter(
      (pool) => pool.environment === environment && pool.roles.has(role),
    );
    for (const pool of retiring) {
      pool.retired = true;
      if (
        replace ||
        [...pool.roles].some((other) => !retiredRoles.has(roleKey(environment, other)))
      ) {
        pools.delete(pool.key);
        if (pool.open > 0) {
          replaced.add(pool);
        }
      }
    }
    waiters.rejectForPools(retiring, environment);
    return Promise.all(retiring.flatMap((pool) => closeIdle(pool, "retired"))).then(
      () => undefined,
    );
  }

  return {
    poolFor,
    getPool: (key) => pools.get(key),
    hasWaiters: (pool) => waiters.has(pool),
    tryGrant,
    admit,
    wait: (pool, target, context) => waiters.enqueue(pool, target, context),
    countInFlight,
    pump,
    lease: (pool, entry) => createPoolLease(lifecycle, pool, entry),
    closeIdle,
    retirePools,
    stats() {
      return {
        pools: Object.fromEntries(
          [...pools.values()].map((pool) => [
            pool.key,
            {
              open: pool.open,
              idle: pool.idle.length,
              waiters: waiters.count(pool),
            },
          ]),
        ),
        heldPools: heldPools(),
        inFlightByHost: Object.fromEntries(inFlightByHost),
        inFlightByEnvironment: Object.fromEntries(inFlightByEnvironment),
      };
    },
    async closeAll() {
      waiters.rejectAllShuttingDown();
      await Promise.all([...pools.values()].flatMap((pool) => closeIdle(pool, "retired")));
    },
  };
}
