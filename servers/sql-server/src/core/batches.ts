import { nString, quoteIdent } from "./catalog-sql.ts";
import { WRITE_MAX_ROWS_CEILING } from "./config-rules.ts";

export const IDENTITY_DRIFT_NUMBER = 51000;
export const EXPECT_MISMATCH_NUMBER = 51001;
export const LOCK_TIMEOUT_NUMBER = 1222;

export type DmlKind = "INSERT" | "UPDATE" | "DELETE" | "MERGE";

export const GUARD_REFUSALS = Object.freeze({
  insteadOf: Object.freeze({
    number: 51010,
    text: "an enabled INSTEAD OF trigger could run in place of the statement",
  }),
  linkedServer: Object.freeze({
    number: 51011,
    text: "the server has a linked server, and a write that runs without approval may not run where one could be reached",
  }),
} as const);

const DEADLOCK_PRIORITIES = /^(LOW|NORMAL|HIGH|-?(10|[0-9]))$/;

const DML_EVENTS: Readonly<Record<DmlKind, readonly string[]>> = Object.freeze({
  INSERT: ["INSERT"],
  UPDATE: ["UPDATE"],
  DELETE: ["DELETE"],
  MERGE: ["INSERT", "UPDATE", "DELETE"],
});

function assertExpectedRows(expectedRows: number): void {
  if (
    !Number.isInteger(expectedRows) ||
    expectedRows < 0 ||
    expectedRows > WRITE_MAX_ROWS_CEILING
  ) {
    throw new RangeError(`expectedRows must be an integer from 0 to ${WRITE_MAX_ROWS_CEILING}`);
  }
}

export function writeBatch(
  statement: string,
  expectedRows: number,
  kind: DmlKind,
  options: { readonly unapproved?: boolean } = {},
): string {
  assertExpectedRows(expectedRows);
  const events = DML_EVENTS[kind].map((event) => `N'${event}'`).join(", ");
  const lines = [
    "DECLARE @affected bigint;",
    ...(options.unapproved
      ? [
          "IF EXISTS (SELECT 1 FROM sys.servers WHERE server_id <> 0)",
          `  THROW ${GUARD_REFUSALS.linkedServer.number}, N'${GUARD_REFUSALS.linkedServer.text}', 1;`,
        ]
      : []),
    "IF EXISTS (SELECT 1 FROM sys.triggers AS tr JOIN sys.trigger_events AS te ON te.object_id = tr.object_id",
    `  WHERE tr.is_instead_of_trigger = 1 AND tr.is_disabled = 0 AND te.type_desc IN (${events}))`,
    `  THROW ${GUARD_REFUSALS.insteadOf.number}, N'${GUARD_REFUSALS.insteadOf.text}', 1;`,
    "BEGIN TRANSACTION;",
    statement,
    "SET @affected = ROWCOUNT_BIG();",
    `IF @affected <> ${expectedRows} ROLLBACK TRANSACTION;`,
    `SELECT CAST(CASE WHEN @affected = ${expectedRows} THEN 1 ELSE 0 END AS bit) AS [matched], @affected AS [affected];`,
  ];
  return lines.join("\n");
}

export const COMMIT_BATCH =
  "IF @@TRANCOUNT > 0 BEGIN COMMIT TRANSACTION; SELECT CAST(1 AS bit) AS [committed]; END ELSE SELECT CAST(0 AS bit) AS [committed];";

export const ROLLBACK_BATCH = "IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;";

export const TRANCOUNT_CHECK = "SELECT @@TRANCOUNT AS trancount;";

export interface GuardBatchOptions {
  readonly deadlockPriority?: string;
  readonly expect?: {
    readonly serverName?: string | undefined;
    readonly engineEdition?: number | undefined;
  };
}

export function guardBatch(lockTimeoutMs: number, options: GuardBatchOptions = {}): string {
  const priority = options.deadlockPriority ?? "LOW";
  if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs < -1) {
    throw new RangeError(`lockTimeoutMs must be an integer >= -1, got ${lockTimeoutMs}`);
  }
  if (!DEADLOCK_PRIORITIES.test(priority)) {
    throw new RangeError(`invalid deadlockPriority: ${priority}`);
  }
  const lines = [
    "IF @@TRANCOUNT > 0 ROLLBACK;",
    "SET IMPLICIT_TRANSACTIONS OFF;",
    "SET XACT_ABORT ON;",
    "SET TRANSACTION ISOLATION LEVEL READ COMMITTED;",
    `SET LOCK_TIMEOUT ${lockTimeoutMs};`,
    `SET DEADLOCK_PRIORITY ${priority};`,
    `IF ORIGINAL_LOGIN() <> SUSER_SNAME() THROW ${IDENTITY_DRIFT_NUMBER}, N'the connection is not signed in as its own login', 1;`,
  ];
  if (options.expect !== undefined) {
    const checks: string[] = [];
    if (options.expect.serverName !== undefined) {
      checks.push(`ISNULL(@@SERVERNAME, N'') <> ${nString(options.expect.serverName)}`);
    }
    if (options.expect.engineEdition !== undefined) {
      checks.push(
        `ISNULL(CAST(SERVERPROPERTY('EngineEdition') AS int), 0) <> ${options.expect.engineEdition}`,
      );
    }
    if (checks.length > 0) {
      lines.push(
        `IF ${checks.join(" OR ")} THROW ${EXPECT_MISMATCH_NUMBER}, N'the server is not the one expect names', 1;`,
      );
    }
  }
  lines.push("SELECT CAST(SERVERPROPERTY('EngineEdition') AS int) AS engineEdition;");
  return lines.join("\n");
}

export const impersonateBatch = (reader: string): string =>
  `DECLARE @c varbinary(100);\nEXECUTE AS USER = ${nString(reader)} WITH COOKIE INTO @c;\nSELECT @c AS cookie;`;

export const revertBatch = (database: string, cookie: string): string =>
  `USE ${quoteIdent(database)};\nREVERT WITH COOKIE = ${cookie};\nSELECT CASE WHEN SUSER_SNAME() = ORIGINAL_LOGIN() THEN 1 ELSE 0 END AS reverted;`;
