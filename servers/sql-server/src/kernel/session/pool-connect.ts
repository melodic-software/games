import { type BreakerTracker, within } from "./pool-breaker.ts";
import {
  buildDriverTarget,
  connectOutcome,
  errorShape,
  finalizeConnectFailure,
  getErrorClosing,
  isTransientConnectError,
  retryDelayMs,
  setErrorClosing,
  signInForRequest,
} from "./pool-connect-errors.ts";
import {
  CallCancelled,
  type DriverConnection,
  type DriverPort,
  LOGIN_FAILED,
  type LoginFailureHook,
  type PoolCheckoutRequest,
  type PoolClock,
  type PoolLogFn,
  roleKey,
  type SessionRole,
  type TimerHandle,
} from "./pool-types.ts";

const LOGIN_FAILURE_WINDOW_MS = 60_000;

export { getErrorClosing };

export interface ConnectorOptions {
  readonly driver: DriverPort;
  readonly clock: PoolClock;
  readonly log: PoolLogFn;
  readonly onLoginFailure?: LoginFailureHook | undefined;
  readonly random: () => number;
  readonly breaker: BreakerTracker;
}

export interface PoolConnector {
  connect(request: PoolCheckoutRequest): Promise<DriverConnection>;
  loginHook(environment: string, role: SessionRole): Promise<boolean>;
}

export function createPoolConnector({
  driver,
  clock,
  log,
  onLoginFailure,
  random,
  breaker,
}: ConnectorOptions): PoolConnector {
  const loginFailures = new Map<string, number>();

  async function loginHook(environment: string, role: SessionRole): Promise<boolean> {
    if (onLoginFailure === undefined) {
      return false;
    }
    const key = roleKey(environment, role);
    const last = loginFailures.get(key);
    if (last !== undefined && clock.monotonic() - last < LOGIN_FAILURE_WINDOW_MS) {
      return false;
    }
    loginFailures.set(key, clock.monotonic());
    try {
      return Object.is(
        await Promise.resolve(
          onLoginFailure({ environment, role, windowMs: LOGIN_FAILURE_WINDOW_MS }),
        ),
        true,
      );
    } catch (error) {
      log({ event: "login-hook-failed", environment, role, error });
      return false;
    }
  }

  async function attempt(
    request: PoolCheckoutRequest,
    authentication: unknown,
    connectDeadline: number,
  ): Promise<DriverConnection> {
    const target = buildDriverTarget(
      request,
      authentication,
      Math.max(1, connectDeadline - clock.monotonic()),
    );
    const controller = new AbortController();
    const opening = Promise.resolve().then(() =>
      driver.open(target, { signal: controller.signal }),
    );
    try {
      return await within(clock, () => opening, {
        deadline: connectDeadline,
        phase: "connect",
        environment: request.binding.environment,
        signal: request.signal,
        onExpire: () => controller.abort(),
      });
    } catch (error) {
      const closed = errorShape(error)?.closed;
      setErrorClosing(
        error,
        closed === undefined
          ? opening.then(
              (connection) => connection.close(),
              (failure: unknown) => errorShape(failure)?.closed,
            )
          : closed,
      );
      throw error;
    }
  }

  const signInFor = (request: PoolCheckoutRequest, trial: boolean): Promise<unknown> =>
    signInForRequest(clock, breaker, request, trial);

  async function waitRetryBackoff(
    raw: unknown,
    delay: number,
    request: PoolCheckoutRequest,
    trial: boolean,
  ): Promise<void> {
    const { binding, settings, role, deadline, signal } = request;
    const environment = binding.environment;
    log({
      event: "retry",
      environment,
      role,
      delayMs: Math.round(delay),
      number: errorShape(raw)?.number,
    });
    await getErrorClosing(raw)?.catch(() => {});
    let timer: TimerHandle | undefined;
    try {
      await within(
        clock,
        () =>
          new Promise<void>((resolve) => {
            timer = clock.setTimeout(resolve, delay);
          }),
        { deadline, phase: "connect", environment, signal },
      );
    } catch (stopped) {
      clock.clearTimeout(timer);
      breaker.clearTrial(environment, settings, trial);
      throw stopped;
    }
  }

  async function tryTransientRetry(
    raw: unknown,
    request: PoolCheckoutRequest,
    trial: boolean,
  ): Promise<boolean> {
    const delay = retryDelayMs(raw, request.settings, random);
    if (request.deadline - clock.monotonic() - delay <= 0) {
      return false;
    }
    await waitRetryBackoff(raw, delay, request, trial);
    return true;
  }

  async function tryLoginHookRetry(
    raw: unknown,
    request: PoolCheckoutRequest,
    mayRetry: () => boolean,
  ): Promise<boolean> {
    const shape = errorShape(raw);
    if (shape?.kind !== "login" || shape.number !== LOGIN_FAILED) {
      return false;
    }
    const refetched = await loginHook(request.binding.environment, request.role);
    return refetched && mayRetry();
  }

  async function handleConnectFailure(
    raw: unknown,
    request: PoolCheckoutRequest,
    context: { readonly trial: boolean; readonly mayRetry: () => boolean },
  ): Promise<"reauth" | "retry"> {
    const { binding, settings } = request;
    const environment = binding.environment;
    const error = connectOutcome(raw, environment);
    const rawClosing = getErrorClosing(raw);
    if (rawClosing !== undefined && error !== raw) {
      setErrorClosing(error, rawClosing);
    }
    if (error instanceof CallCancelled) {
      breaker.clearTrial(environment, settings, context.trial);
      throw error;
    }
    const refused = Boolean(request.refusalExpected) && errorShape(raw)?.kind === "login";
    if (!refused && (await tryLoginHookRetry(raw, request, context.mayRetry))) {
      return "reauth";
    }
    if (
      !refused &&
      isTransientConnectError(raw) &&
      context.mayRetry() &&
      (await tryTransientRetry(raw, request, context.trial))
    ) {
      return "retry";
    }
    finalizeConnectFailure(breaker, raw, error, {
      environment,
      settings,
      trial: context.trial,
      refused,
    });
    throw error;
  }

  async function connect(request: PoolCheckoutRequest): Promise<DriverConnection> {
    const { binding, settings, role, deadline } = request;
    const environment = binding.environment;
    const trial = breaker.pass(environment, settings);
    let authentication = await signInFor(request, trial);
    let tries = 0;
    const mayRetry = (): boolean =>
      role === "read" && !request.retried && tries <= settings.retry.maxRetries;
    for (;;) {
      tries += 1;
      const connectDeadline = Math.min(
        deadline,
        clock.monotonic() + settings.connection.connectTimeoutMs,
      );
      try {
        const connection = await attempt(request, authentication, connectDeadline);
        breaker.record(environment, settings, trial, "success");
        return connection;
      } catch (raw) {
        const next = await handleConnectFailure(raw, request, { trial, mayRetry });
        if (next === "reauth") {
          authentication = await signInFor(request, trial);
        }
      }
    }
  }

  return { connect, loginHook };
}
