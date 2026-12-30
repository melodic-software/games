import {
  DATABASE_SCOPE,
  DESCRIBE_CANDIDATES,
  DESCRIBE_COLUMNS,
  DESCRIBE_INDEXES,
  DESCRIBE_KEYS,
  LIST_DATABASES,
  listObjectsSql,
  listSchemasSql,
} from "../core/catalog-sql.ts";
import { OutcomeError, ToolInputError } from "../core/outcomes.ts";
import { applyQueryHints } from "../core/query-hints.ts";
import type { SqlSession, StatementResult } from "./session.ts";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const AZURE_SQL_DATABASE = 5;
const SERVER_CATALOG = "master";

export function toRecords(set: StatementResult | undefined): Array<Record<string, unknown>> {
  if (set === undefined) {
    return [];
  }
  return set.rows.map((row) =>
    Object.fromEntries(set.columns.map((col, idx) => [col, row[idx] ?? null])),
  );
}

export const anyTruncated = (sets: readonly (StatementResult | undefined)[]): boolean =>
  sets.some((set) => Boolean(set?.truncated));

export const displayName = (schema: string | undefined, name: string): string =>
  schema === undefined ? name : `${schema}.${name}`;

export async function runListDatabases(
  session: SqlSession,
  database: string,
  signal?: AbortSignal,
): Promise<{
  readonly databases: string[];
  readonly complete: boolean;
  readonly reason?: string;
}> {
  const [scope, local] = await session.run(
    database,
    [{ sql: DATABASE_SCOPE }, { sql: LIST_DATABASES }],
    { signal },
  );
  const engineEdition = scope?.rows[0]?.[0];
  const seesEvery = scope?.rows[0]?.[1];
  const localNames = toRecords(local)
    .map((row) => String(row["name"] ?? ""))
    .filter((name) => name !== "");

  if (engineEdition === AZURE_SQL_DATABASE) {
    try {
      const [server] = await session.run(SERVER_CATALOG, [{ sql: LIST_DATABASES }], { signal });
      const names = toRecords(server)
        .map((row) => String(row["name"] ?? ""))
        .filter((name) => name !== "");
      const filtered = names.filter((name) => session.binding.allows(name)).sort(byCodeUnit);
      return server?.truncated
        ? {
            databases: filtered,
            complete: false,
            reason: "sys.databases exceeded limits.rowCap",
          }
        : { databases: filtered, complete: true };
    } catch (error) {
      if (error instanceof OutcomeError && error.code === "auth-failed") {
        return {
          databases: localNames.filter((name) => session.binding.allows(name)).sort(byCodeUnit),
          complete: false,
          reason: "the read login cannot sign in to master; showing only visible databases",
        };
      }
      throw error;
    }
  }

  const databases = localNames.filter((name) => session.binding.allows(name)).sort(byCodeUnit);
  if (anyTruncated([scope, local])) {
    return {
      databases,
      complete: false,
      reason: "sys.databases exceeded limits.rowCap",
    };
  }
  return seesEvery === 1
    ? { databases, complete: true }
    : {
        databases,
        complete: false,
        reason: "the read login lacks VIEW ANY DATABASE in master; showing only visible databases",
      };
}

export async function runListObjects(
  session: SqlSession,
  database: string,
  schemas: readonly string[],
  signal?: AbortSignal,
): Promise<{
  readonly schemas: string[];
  readonly objects: Array<Record<string, unknown>>;
  readonly truncated: boolean;
}> {
  const params = Object.fromEntries(schemas.map((name, i) => [`schema${i}`, name]));
  const sets = await session.run(
    database,
    [
      { sql: listSchemasSql(schemas.length), params },
      { sql: listObjectsSql(schemas.length), params },
    ],
    { signal },
  );
  return {
    schemas: toRecords(sets[0]).map((row) => String(row["schema"] ?? "")),
    objects: toRecords(sets[1]),
    truncated: anyTruncated(sets),
  };
}

export interface NamedTarget {
  readonly database: string;
  readonly name: string;
  readonly schema?: string | undefined;
}

export function runNamedQueries(
  session: SqlSession,
  target: NamedTarget,
  queries: readonly string[],
  signal?: AbortSignal,
): Promise<StatementResult[]> {
  const params = { schema: target.schema, name: target.name };
  return session.run(
    target.database,
    queries.map((sql) => ({ sql, params })),
    { signal },
  );
}

export async function runDescribeObject(
  session: SqlSession,
  target: NamedTarget,
  signal?: AbortSignal,
): Promise<{
  readonly columns: Array<Record<string, unknown>>;
  readonly keys: Array<Record<string, unknown>>;
  readonly indexes: Array<Record<string, unknown>>;
  readonly truncated: boolean;
}> {
  const sets = await runNamedQueries(
    session,
    target,
    [DESCRIBE_COLUMNS, DESCRIBE_KEYS, DESCRIBE_INDEXES, DESCRIBE_CANDIDATES],
    signal,
  );
  const [columns, keys, indexes, candidates] = sets;
  if ((columns?.rows.length ?? 0) === 0) {
    const schemas = toRecords(candidates).map((row) => String(row["schema"] ?? ""));
    const message =
      schemas.length > 1
        ? `${target.database} has a table or view named ${target.name} in schemas ${schemas.join(", ")}; pass schema`
        : `${target.database} has no table or view named ${displayName(target.schema, target.name)} visible to this login`;
    throw new OutcomeError(message, {
      code: "server-error",
      phase: "execute",
      environment: session.binding.environment,
      sent: true,
    });
  }
  return {
    columns: toRecords(columns),
    keys: toRecords(keys),
    indexes: toRecords(indexes),
    truncated: anyTruncated(sets),
  };
}

export interface QueryResultSet {
  readonly columns: string[];
  readonly rows: unknown[][];
  readonly rowCount: number;
}

export async function runQuery(
  session: SqlSession,
  database: string,
  sql: string,
  signal?: AbortSignal,
): Promise<{
  readonly columns: string[];
  readonly rows: unknown[][];
  readonly rowCount: number;
  readonly resultSets?: readonly QueryResultSet[];
  readonly truncated: boolean;
  readonly truncatedBy?: "rows" | "chars" | undefined;
}> {
  const hinted = applyQueryHints(sql, session.binding.limits);
  if (!hinted.ok) {
    throw new ToolInputError(`cannot apply query limits: ${hinted.reason}`, {
      code: "statement-refused",
      environment: session.binding.environment,
    });
  }
  const [result] = await session.run(database, [{ sql: hinted.sql }], {
    signal,
    charBound: {
      max: session.maxResultChars,
      envelope: (columns) =>
        JSON.stringify({
          columns,
          rows: [],
          rowCount: Number.MAX_SAFE_INTEGER,
          truncated: true,
          truncatedBy: "chars",
        }).length,
    },
  });
  const sets = result?.resultSets ?? [];
  const first = sets[0];
  const cols = first?.columns ?? result?.columns ?? [];
  const rows = first?.rows ?? result?.rows ?? [];
  const truncated = Boolean(result?.truncated);
  return {
    columns: cols,
    rows,
    rowCount: rows.length,
    ...(sets.length > 1
      ? {
          resultSets: sets.map((set) => ({
            columns: set.columns,
            rows: set.rows,
            rowCount: set.rows.length,
          })),
        }
      : {}),
    truncated,
    ...(truncated ? { truncatedBy: result?.truncatedBy ?? "rows" } : {}),
  };
}
