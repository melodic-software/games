import { guardBatch, impersonateBatch, revertBatch, TRANCOUNT_CHECK } from "../core/framing.ts";
import { OutcomeError } from "../core/outcomes.ts";
import type { BoundEnvironment } from "../core/policy.ts";
import { resolveEffectiveSettings } from "../core/preview-tokens.ts";
import type { AuthResolver } from "./config-file.ts";
import type { DriverConnection, SqlDriver } from "./driver.ts";
import {
  type CharBound,
  createSlotLimiter,
  type RunState,
  runStatementStep,
  type StatementRequest,
  type StatementResult,
} from "./session-collector.ts";
import { classifySessionError } from "./session-errors.ts";

export type { StatementResult } from "./session-collector.ts";

const APP_NAME = "sql-server-mcp (agent session)";

interface SessionRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly holdAfterSend?: boolean | undefined;
  readonly charBound?: CharBound | undefined;
}

export interface SqlSession {
  readonly binding: BoundEnvironment;
  readonly maxResultChars: number;
  run(
    database: string,
    statements: readonly StatementRequest[],
    options?: SessionRunOptions,
  ): Promise<StatementResult[]>;
  close(): Promise<void>;
}

export interface CreateSessionOptions {
  readonly driver: SqlDriver;
  readonly resolveAuth: AuthResolver;
  readonly role?: "read" | "write" | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly now?: (() => number) | undefined;
}

async function readScalar(connection: DriverConnection, sql: string): Promise<unknown> {
  let value: unknown;
  await connection.runBatch(sql, {
    onRow: (row) => {
      value = row[0];
    },
  });
  return value;
}

async function impersonateIfNeeded(
  connection: DriverConnection,
  reader: string | undefined,
  environment: string,
): Promise<string | undefined> {
  if (reader === undefined) {
    return undefined;
  }
  const cookie = await readScalar(connection, impersonateBatch(reader));
  if (typeof cookie !== "string" || !/^0x[0-9a-f]+$/i.test(cookie)) {
    throw new OutcomeError(`${environment}: server returned no impersonation cookie`, {
      code: "internal",
      phase: "execute",
      environment,
    });
  }
  return cookie;
}

async function stopIfHalted(
  connection: DriverConnection,
  req: StatementRequest,
  result: StatementResult,
): Promise<boolean> {
  if (req.shouldContinue?.(result) !== false) {
    return false;
  }
  if (req.onStopSql !== undefined) {
    await connection.runBatch(req.onStopSql);
  }
  return true;
}

export function createSession(
  binding: BoundEnvironment,
  options: CreateSessionOptions,
): SqlSession {
  const role = options.role ?? "read";
  const settings = resolveEffectiveSettings(
    binding,
    role === "write" ? binding.write?.limits : undefined,
  );
  const auth = role === "write" && binding.write !== undefined ? binding.write.auth : binding.auth;
  const reader =
    role === "read" && binding.readMode === "impersonated-reader" ? binding.read.reader : undefined;
  const now = options.now ?? Date.now;
  const slots = createSlotLimiter(settings.connection.poolMax, binding.environment, now);
  const openConnections = new Set<DriverConnection>();

  async function runStatements(
    connection: DriverConnection,
    statements: readonly StatementRequest[],
    runOpts: SessionRunOptions,
    state: RunState,
  ): Promise<{ readonly results: StatementResult[]; readonly truncated: boolean }> {
    const results: StatementResult[] = [];
    for (let i = 0; i < statements.length; i += 1) {
      const req = statements[i];
      if (req === undefined) {
        continue;
      }
      state.stmtIdx = i;
      state.sent = true;
      const result = await runStatementStep(connection, req, {
        rowCap: settings.limits.rowCap,
        environment: binding.environment,
        charBound: i === 0 ? runOpts.charBound : undefined,
        state,
      });
      results.push(result);
      if (result.truncated) {
        return { results, truncated: true };
      }
      if (await stopIfHalted(connection, req, result)) {
        break;
      }
    }
    return { results, truncated: false };
  }

  async function runOnConnection(
    connection: DriverConnection,
    database: string,
    statements: readonly StatementRequest[],
    runOpts: SessionRunOptions,
    state: RunState,
  ): Promise<StatementResult[]> {
    const guard = guardBatch(settings.limits.lockTimeoutMs, {
      deadlockPriority: settings.limits.deadlockPriority,
      ...(binding.expect === undefined ? {} : { expect: binding.expect }),
    });
    await connection.runBatch(guard);
    const cookie = await impersonateIfNeeded(connection, reader, binding.environment);
    const { results, truncated } = await runStatements(connection, statements, runOpts, state);
    if (truncated) {
      return results;
    }
    if (cookie !== undefined) {
      await readScalar(connection, revertBatch(database, cookie));
    }
    await readScalar(connection, TRANCOUNT_CHECK);
    return results;
  }

  return {
    binding,
    maxResultChars: settings.limits.maxResultChars,
    async run(database, statements, runOpts = {}) {
      const deadline = now() + settings.limits.wallClockMs;
      await slots.acquire(deadline, runOpts.signal);
      let connection: DriverConnection | undefined;
      let phase: "connect" | "execute" = "connect";
      const state: RunState = {
        sent: false,
        capped: false,
        timedOut: false,
        cancelled: false,
        stmtIdx: 0,
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onAbort = (): void => {
        if (runOpts.holdAfterSend && state.sent) {
          options.log?.(
            `sql-server: event=cancel-held environment=${binding.environment} role=${role}`,
          );
          return;
        }
        state.cancelled = true;
        connection?.cancel();
      };
      try {
        const authentication = await options.resolveAuth(binding.environment, auth);
        connection = await options.driver.open(
          {
            server: binding.server,
            port: binding.port,
            instanceName: binding.instanceName,
            database,
            appName: settings.connection.appName ?? APP_NAME,
            connectTimeoutMs: settings.connection.connectTimeoutMs,
            authentication,
            tls: {
              encrypt: settings.connection.encrypt,
              trustServerCertificate: settings.connection.trustServerCertificate,
              hostNameInCertificate: settings.connection.hostNameInCertificate,
              caFile: settings.connection.caFile,
            },
          },
          { signal: runOpts.signal },
        );
        openConnections.add(connection);
        phase = "execute";
        timer = setTimeout(
          () => {
            if (!state.capped) {
              state.timedOut = true;
              connection?.cancel();
            }
          },
          Math.max(1, Math.min(settings.limits.requestTimeoutMs, deadline - now())),
        );
        timer.unref?.();
        if (runOpts.signal?.aborted) {
          onAbort();
        } else {
          runOpts.signal?.addEventListener("abort", onAbort, { once: true });
        }
        if (state.cancelled) {
          throw new OutcomeError(`${binding.environment}: cancelled before send`, {
            code: "failed-before-send",
            phase,
            environment: binding.environment,
            sent: false,
          });
        }
        return await runOnConnection(connection, database, statements, runOpts, state);
      } catch (error) {
        const classified = classifySessionError(error, {
          environment: binding.environment,
          phase,
          sent: state.sent,
          timedOut: state.timedOut,
          timerMs: settings.limits.requestTimeoutMs,
        });
        classified.statementIndex = state.stmtIdx;
        throw classified;
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        runOpts.signal?.removeEventListener("abort", onAbort);
        if (connection !== undefined) {
          openConnections.delete(connection);
          await connection.close().catch(() => undefined);
        }
        slots.release();
      }
    },
    async close() {
      await Promise.allSettled([...openConnections].map((conn) => conn.close()));
      openConnections.clear();
    },
  };
}
