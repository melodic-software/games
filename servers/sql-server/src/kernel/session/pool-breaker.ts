import type { EffectiveSettings } from "../config/defaults.ts";
import { OutcomeError, type OutcomePhase } from "../policy/outcomes.ts";
import { CallCancelled, type PoolClock, type PoolLogFn } from "./pool-types.ts";

interface BreakerState {
  failures: number;
  open: boolean;
  openedAt: number;
  breakMs: number;
  trial: boolean;
}

export interface WithinOptions {
  readonly deadline: number;
  readonly phase: OutcomePhase;
  readonly environment: string;
  readonly signal?: AbortSignal | undefined;
  readonly onExpire?: (() => void) | undefined;
}

export interface BreakerTracker {
  pass(environment: string, settings: EffectiveSettings): boolean;
  clearTrial(environment: string, settings: EffectiveSettings, trial: boolean): void;
  record(
    environment: string,
    settings: EffectiveSettings,
    trial: boolean,
    outcome: "success" | "reachable" | "failure",
  ): void;
}

const noop = (): void => {};

export function within<T>(
  clock: PoolClock,
  work: () => Promise<T> | T,
  { deadline, phase, environment, signal, onExpire = noop }: WithinOptions,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const finish = (action: () => void): void => {
      if (done) {
        return;
      }
      done = true;
      clock.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      action();
    };
    const timer = clock.setTimeout(
      () => {
        onExpire();
        finish(() =>
          reject(
            new OutcomeError(
              `${environment}: the call ran out of its time budget in the ${phase} phase`,
              { code: "timeout", phase, environment },
            ),
          ),
        );
      },
      Math.max(0, deadline - clock.monotonic()),
    );
    const onAbort = (): void => {
      onExpire();
      finish(() => reject(new CallCancelled()));
    };
    if (signal?.aborted) {
      onAbort();
    } else {
      signal?.addEventListener("abort", onAbort, { once: true });
    }
    Promise.resolve()
      .then(work)
      .then(
        (value) => finish(() => resolve(value)),
        (error: unknown) => finish(() => reject(error)),
      );
  });
}

export function createBreakerTracker(clock: PoolClock, log: PoolLogFn): BreakerTracker {
  const breakers = new Map<string, BreakerState>();

  function breakerFor(environment: string, settings: EffectiveSettings): BreakerState {
    let breaker = breakers.get(environment);
    if (breaker === undefined) {
      breaker = {
        failures: 0,
        open: false,
        openedAt: 0,
        breakMs: settings.breaker.breakMs,
        trial: false,
      };
      breakers.set(environment, breaker);
    }
    return breaker;
  }

  function recordFailure(
    environment: string,
    settings: EffectiveSettings,
    breaker: BreakerState,
    trial: boolean,
  ): void {
    if (trial) {
      breaker.breakMs = Math.min(breaker.breakMs * 2, settings.breaker.maxBreakMs);
      breaker.openedAt = clock.monotonic();
      log({ event: "breaker-open", environment, breakMs: breaker.breakMs });
      return;
    }
    breaker.failures += 1;
    if (!breaker.open && breaker.failures >= settings.breaker.failureThreshold) {
      Object.assign(breaker, { open: true, openedAt: clock.monotonic() });
      log({ event: "breaker-open", environment, breakMs: breaker.breakMs });
    }
  }

  return {
    pass(environment, settings) {
      if (!(settings.breaker.enabled ?? true)) {
        breakers.delete(environment);
        return false;
      }
      const breaker = breakerFor(environment, settings);
      if (!breaker.open) {
        return false;
      }
      if (clock.monotonic() - breaker.openedAt >= breaker.breakMs && !breaker.trial) {
        breaker.trial = true;
        return true;
      }
      throw new OutcomeError(
        `${environment}: recent connects failed, so the breaker holds calls off until its break ends`,
        { code: "unreachable", phase: "breaker", environment },
      );
    },

    clearTrial(environment, settings, trial) {
      if (trial) {
        breakerFor(environment, settings).trial = false;
      }
    },

    record(environment, settings, trial, outcome) {
      if (!(settings.breaker.enabled ?? true)) {
        return;
      }
      const breaker = breakerFor(environment, settings);
      if (trial) {
        breaker.trial = false;
      }
      if (outcome === "success" || outcome === "reachable") {
        if (breaker.open) {
          log({ event: "breaker-closed", environment });
        }
        Object.assign(breaker, { failures: 0, open: false, breakMs: settings.breaker.breakMs });
        return;
      }
      recordFailure(environment, settings, breaker, trial);
    },
  };
}
