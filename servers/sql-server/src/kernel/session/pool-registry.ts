import { OutcomeError } from "../policy/outcomes.ts";
import { createBreakerTracker } from "./pool-breaker.ts";
import { createPoolConnector, getErrorClosing } from "./pool-connect.ts";
import { authOf, compareConnectionIdentity, connectionIdentity } from "./pool-identity.ts";
import { createPoolSlots } from "./pool-slots.ts";
import {
  CallCancelled,
  LOGIN_FAILED,
  type PoolCheckoutRequest,
  type PoolLease,
  type PoolRegistry,
  type PoolRegistryOptions,
  type PoolState,
  poolKey,
  retiredError,
  roleKey,
  type SessionRole,
} from "./pool-types.ts";

export { authOf, CallCancelled, compareConnectionIdentity, LOGIN_FAILED, poolKey };

export function createPoolRegistry({
  driver,
  clock,
  log = () => {},
  limits = {},
  onLoginFailure,
  random = Math.random,
}: PoolRegistryOptions): PoolRegistry {
  const retiredRoles = new Set<string>();
  let closed = false;
  const breaker = createBreakerTracker(clock, log);
  const connector = createPoolConnector({ driver, clock, log, onLoginFailure, random, breaker });
  const slots = createPoolSlots({ clock, log, limits, isClosed: () => closed });

  function assertCheckoutAllowed(
    environment: string,
    role: SessionRole,
    signal: AbortSignal | undefined,
  ): void {
    if (closed) {
      throw new OutcomeError(`${environment}: the server is shutting down`, {
        code: "unreachable",
        phase: "queue",
        environment,
      });
    }
    if (signal?.aborted) {
      throw new CallCancelled();
    }
    if (retiredRoles.has(roleKey(environment, role))) {
      throw retiredError(environment);
    }
  }

  async function openForPool(
    pool: PoolState,
    request: PoolCheckoutRequest,
    target: string,
  ): Promise<PoolLease> {
    try {
      const connection = await connector.connect(request);
      return slots.lease(pool, {
        connection,
        target,
        openedAt: clock.monotonic(),
        uses: 0,
        idleTimer: undefined,
      });
    } catch (error) {
      slots.countInFlight(pool, -1);
      Promise.resolve(getErrorClosing(error))
        .catch(() => {})
        .finally(() => {
          pool.open -= 1;
          slots.pump();
        });
      throw error;
    }
  }

  return {
    async checkout(request) {
      const { binding, role, settings, database, deadline, signal } = request;
      const environment = binding.environment;
      assertCheckoutAllowed(environment, role, signal);
      const pool = slots.poolFor(
        poolKey(environment, request.identity.principalKey(request.auth)),
        binding,
        role,
        settings,
      );
      if (pool.retired) {
        throw retiredError(environment);
      }
      const { server, port, tls } = connectionIdentity(binding, role, settings);
      const target = JSON.stringify([database, server, port ?? null, tls]);
      const grant = slots.hasWaiters(pool) ? undefined : slots.tryGrant(pool, target);
      const granted =
        grant === undefined
          ? await slots.wait(pool, target, { deadline, signal, environment })
          : slots.admit(pool, grant);
      if ("entry" in granted) {
        return slots.lease(pool, granted.entry);
      }
      return openForPool(pool, request, target);
    },

    retire(environment, role, { replace = false } = {}) {
      if (!replace) {
        retiredRoles.add(roleKey(environment, role));
      }
      return slots.retirePools(environment, role, replace, retiredRoles);
    },

    async authFailed({ environment, role, auth, identity }) {
      const pool = slots.getPool(poolKey(environment, identity.principalKey(auth)));
      if (pool !== undefined) {
        await Promise.all(slots.closeIdle(pool, "auth-failed"));
      }
      return connector.loginHook(environment, role);
    },

    stats: () => slots.stats(),

    async close() {
      closed = true;
      await slots.closeAll();
    },
  };
}
