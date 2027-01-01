import { createHash } from "node:crypto";

import { DEADLOCK_PRIORITY, ISOLATION_LEVEL } from "../config/defaults.ts";
import type { DeadlockPriority } from "../config/types.ts";
import { OutcomeError } from "../policy/outcomes.ts";
import { quoteIdent } from "../policy/tokens.ts";
import {
  CallCancelled,
  type DriverConnection,
  LOGIN_FAILED,
  type PoolLogFn,
  type RunBatchOptions,
  type SessionRole,
} from "./pool-types.ts";

export const APP_NAME = "sql-server-plugin (agent session)";
export const TRANCOUNT_CHECK = "SELECT @@TRANCOUNT AS trancount;";

const IDENTITY_DRIFT = 51000;
const EXPECT_MISMATCH = 51001;
const LOCK_TIMEOUT = 1222;
const DEADLOCK_PRIORITIES = /^(LOW|NORMAL|HIGH|-?(10|[0-9]))$/;

interface DriverErrorLike {
  readonly kind?: unknown;
  readonly number?: unknown;
  readonly message?: unknown;
  outcome?: string;
  environment?: string;
  sent?: boolean;
}

export const errorFields = (error: unknown): DriverErrorLike | undefined =>
  typeof error === "object" && error !== null ? (error as DriverErrorLike) : undefined;

export const refusedSignIn = (error: unknown): boolean => {
  const fields = errorFields(error);
  return fields?.kind === "login" || (fields?.kind === "server" && fields.number === LOGIN_FAILED);
};

export class StaleSignIn extends Error {
  constructor(cause: unknown) {
    super("a reused connection refused the sign-in", { cause });
    this.name = "StaleSignIn";
  }
}

const nString = (value: unknown): string => `N'${String(value).replaceAll("'", "''")}'`;

export const queryHash = (sql: string): string =>
  createHash("sha256").update(sql).digest("hex").slice(0, 16);

interface GuardExpect {
  readonly serverName?: string | undefined;
  readonly engineEdition?: number | undefined;
}

export interface GuardBatchOptions {
  readonly deadlockPriority?: DeadlockPriority | undefined;
  readonly expect?: GuardExpect | undefined;
}

export function guardBatch(
  lockTimeoutMs: number,
  { deadlockPriority = DEADLOCK_PRIORITY, expect }: GuardBatchOptions = {},
): string {
  if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs < -1) {
    throw new Error(`lockTimeoutMs must be an integer, not ${lockTimeoutMs}`);
  }
  if (!DEADLOCK_PRIORITIES.test(String(deadlockPriority))) {
    throw new Error("deadlockPriority must be LOW, NORMAL, HIGH or -10 to 10");
  }
  const lines = [
    "IF @@TRANCOUNT > 0 ROLLBACK;",
    "SET IMPLICIT_TRANSACTIONS OFF;",
    "SET XACT_ABORT ON;",
    `SET TRANSACTION ISOLATION LEVEL ${ISOLATION_LEVEL};`,
    `SET LOCK_TIMEOUT ${lockTimeoutMs};`,
    `SET DEADLOCK_PRIORITY ${deadlockPriority};`,
    `IF ORIGINAL_LOGIN() <> SUSER_SNAME() THROW ${IDENTITY_DRIFT}, N'the connection is not signed in as its own login', 1;`,
  ];
  if (expect !== undefined) {
    const checks = [
      ...(expect.serverName === undefined
        ? []
        : [`ISNULL(@@SERVERNAME, N'') <> ${nString(expect.serverName)}`]),
      ...(expect.engineEdition === undefined
        ? []
        : [
            `ISNULL(CAST(SERVERPROPERTY('EngineEdition') AS int), 0) <> ${Number(expect.engineEdition)}`,
          ]),
    ];
    if (checks.length === 0) {
      throw new Error("expect names neither serverName nor engineEdition");
    }
    lines.push(
      `IF ${checks.join(" OR ")} THROW ${EXPECT_MISMATCH}, N'the server is not the one expect names', 1;`,
    );
  }
  lines.push("SELECT CAST(SERVERPROPERTY('EngineEdition') AS int) AS engineEdition;");
  return lines.join("\n");
}

export const impersonateBatch = (reader: string): string =>
  `DECLARE @c varbinary(100);\nEXECUTE AS USER = ${nString(reader)} WITH COOKIE INTO @c;\nSELECT @c AS cookie;`;

export const revertBatch = (database: string, cookie: string): string =>
  `USE ${quoteIdent(database)};\nREVERT WITH COOKIE = ${cookie};\nSELECT CASE WHEN SUSER_SNAME() = ORIGINAL_LOGIN() THEN 1 ELSE 0 END AS reverted;`;

export const withTimedOut = (error: unknown): Error & { timedOut: true } =>
  Object.assign(error instanceof Error ? error : new Error(String(error)), {
    timedOut: true as const,
  });

export const sendBatch = (
  connection: DriverConnection,
  sql: string,
  options?: RunBatchOptions,
): Promise<void> => Promise.resolve().then(() => connection.runBatch(sql, options));

export async function readScalar(connection: DriverConnection, sql: string): Promise<unknown> {
  let value: unknown;
  await sendBatch(connection, sql, {
    onRow: (values) => {
      value = values[0];
    },
  });
  return value;
}

export interface ClassifyContext {
  readonly environment: string;
  readonly role: SessionRole;
  readonly requestTimeoutMs: number;
  readonly emit: PoolLogFn;
  readonly timedOut: boolean;
  readonly timerMs: number;
  readonly sent: boolean;
  readonly hash?: string | undefined;
}

function classifyServerError(
  error: unknown,
  environment: string,
  sent: boolean,
): OutcomeError | undefined {
  const fields = errorFields(error);
  if (fields?.kind !== "server") {
    return undefined;
  }
  if (fields.number === IDENTITY_DRIFT) {
    return new OutcomeError(
      `${environment}: the connection is not signed in as its own login, so nothing was sent`,
      { code: "identity-drift", environment },
    );
  }
  if (fields.number === EXPECT_MISMATCH) {
    return new OutcomeError(
      `${environment}: the server is not the one the environment's expect block names, so nothing was sent`,
      { code: "refused-identity", environment },
    );
  }
  if (fields.number === LOCK_TIMEOUT) {
    return new OutcomeError(`${environment}: ${String(fields.message ?? "")}`, {
      code: "lock-timeout",
      environment,
      sent,
    });
  }
  return undefined;
}

export function classifySessionError(error: unknown, context: ClassifyContext): Error {
  const { environment, role, requestTimeoutMs, emit, timedOut, timerMs, sent, hash } = context;
  if (error instanceof OutcomeError || error instanceof CallCancelled) {
    return error;
  }
  if (timedOut) {
    const what =
      timerMs === requestTimeoutMs
        ? `${timerMs} ms request timeout`
        : `${timerMs} ms left of its time budget`;
    return new OutcomeError(`the call ran past the ${what} and was cancelled`, {
      code: "timeout",
      phase: "execute",
      environment,
      sent,
      timedOut: sent,
    });
  }
  const serverOutcome = classifyServerError(error, environment, sent);
  if (serverOutcome !== undefined) {
    return serverOutcome;
  }
  const fields = errorFields(error);
  if (fields?.kind === "closed") {
    emit({ event: "connection-lost", environment, role, hash });
    return new OutcomeError(
      `${environment}: the connection ended during the call: ${String(fields.message ?? "")}`,
      { code: "unreachable", phase: "execute", environment, sent },
    );
  }
  if (error instanceof Error && error.name === "DriverError") {
    const target = error as Error & DriverErrorLike;
    target.outcome = "server-error";
    target.environment = environment;
    target.sent = sent;
    return error;
  }
  emit({ event: "internal-error", environment, role, hash, error });
  return new OutcomeError(`${environment}: the call failed inside the server`, {
    code: "internal",
    environment,
    sent,
    cause: error,
  });
}
