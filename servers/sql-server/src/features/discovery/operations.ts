import {
  anyTruncated,
  displayName,
  notVisible,
  padSets,
  type ResultSetView,
  toObjects,
} from "../../kernel/session/result-sets.ts";
import type { Session } from "../../kernel/session/session.ts";
import type { StatementResult } from "../../kernel/session/session-collector.ts";
import {
  DATABASE_SCOPE,
  DESCRIBE_CANDIDATES,
  DESCRIBE_COLUMNS,
  DESCRIBE_INDEXES,
  DESCRIBE_KEYS,
  LIST_DATABASES,
  listObjects,
  listSchemas,
} from "./sql.ts";

const AZURE_SQL_DATABASE = 5;
const SERVER_CATALOG = "master";
const ROW_CAP_REASON = "sys.databases holds more rows than limits.rowCap, so the list stops there";
const LACKS_VIEW_REASON =
  "the read login holds none of ALTER ANY DATABASE, VIEW ANY DATABASE or CREATE DATABASE in master, so sys.databases shows only databases it owns or is connected to";

interface DiscoveryCallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
}

interface ListDatabasesResult {
  readonly names: string[];
  readonly complete: boolean;
  readonly reason?: string | undefined;
}

interface ListObjectsResult {
  readonly schemas: string[];
  readonly objects: Record<string, unknown>[];
  readonly truncated: boolean;
}

interface DescribeObjectResult {
  readonly columns: Record<string, unknown>[];
  readonly keys: Record<string, unknown>[];
  readonly indexes: Record<string, unknown>[];
  readonly truncated: boolean;
}

export interface DiscoveryOperations {
  listDatabases(
    request: { readonly database: string },
    options?: DiscoveryCallOptions,
  ): Promise<ListDatabasesResult>;
  listObjects(
    request: { readonly database: string; readonly schemas?: readonly string[] | undefined },
    options?: DiscoveryCallOptions,
  ): Promise<ListObjectsResult>;
  describeObject(
    request: {
      readonly database: string;
      readonly schema?: string | undefined;
      readonly name: string;
    },
    options?: DiscoveryCallOptions,
  ): Promise<DescribeObjectResult>;
}

const judged = (
  { names, truncated }: { readonly names: string[]; readonly truncated: boolean },
  seesEvery: unknown,
  lacking?: string,
): ListDatabasesResult => {
  if (truncated) {
    return { names, complete: false, reason: ROW_CAP_REASON };
  }
  return seesEvery === 1 ? { names, complete: true } : { names, complete: false, reason: lacking };
};

const refusedSignIn = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const shape = error as { readonly phase?: unknown; readonly cause?: { readonly kind?: unknown } };
  return shape.phase === "connect" && shape.cause?.kind === "login";
};

const asResultViews = (
  sets: readonly (ResultSetView | null)[],
): readonly (ResultSetView | undefined)[] => sets.map((set) => set ?? undefined);

const stringField = (rows: Record<string, unknown>[], key: string): string[] =>
  rows.map((row) => String(row[key]));

export const discoveryOperations = (session: Session): DiscoveryOperations => ({
  async listDatabases({ database }, { signal, startedAt } = {}) {
    const raw = await session.run(database, [{ sql: DATABASE_SCOPE }, { sql: LIST_DATABASES }], {
      signal,
      startedAt,
    });
    const [scope, local] = padSets(asResultViews(raw), 2);
    const [engineEdition, seesEvery] = scope?.rows[0] ?? [];
    const shown = {
      names: local === undefined ? [] : stringField(toObjects(local), "name"),
      truncated: anyTruncated(
        [scope, local].filter((set): set is ResultSetView => set !== undefined),
      ),
    };
    if (engineEdition !== AZURE_SQL_DATABASE) {
      return judged(shown, seesEvery, LACKS_VIEW_REASON);
    }
    let sets: (ResultSetView | null)[];
    try {
      sets = await session.run(SERVER_CATALOG, [{ sql: LIST_DATABASES }], {
        signal,
        startedAt,
        refusalExpected: true,
      });
    } catch (error: unknown) {
      if (!refusedSignIn(error)) {
        throw error;
      }
      return {
        names: shown.names,
        complete: false,
        reason:
          "the read login cannot sign in to master, so only what the default database shows is listed",
      };
    }
    const [server] = padSets(asResultViews(sets), 1);
    const names = server === undefined ? [] : stringField(toObjects(server), "name");
    return judged({ names, truncated: Boolean(server?.truncated) }, 1);
  },

  async listObjects({ database, schemas = [] }, { signal, startedAt } = {}) {
    const params = Object.fromEntries(schemas.map((name, i) => [`schema${i}`, name]));
    const raw = await session.run(
      database,
      [
        { sql: listSchemas(schemas.length), params },
        { sql: listObjects(schemas.length), params },
      ],
      { signal, startedAt },
    );
    const present = raw.filter((set): set is StatementResult => set !== null);
    const [schemaSet, objects] = padSets(asResultViews(raw), 2);
    return {
      schemas: schemaSet === undefined ? [] : stringField(toObjects(schemaSet), "schema"),
      objects: objects === undefined ? [] : toObjects(objects),
      truncated: anyTruncated(present),
    };
  },

  async describeObject({ database, schema, name }, { signal, startedAt } = {}) {
    const params = { schema, name };
    const raw = await session.run(
      database,
      [
        { sql: DESCRIBE_COLUMNS, params },
        { sql: DESCRIBE_KEYS, params },
        { sql: DESCRIBE_INDEXES, params },
        { sql: DESCRIBE_CANDIDATES, params },
      ],
      { signal, startedAt },
    );
    const present = raw.filter((set): set is StatementResult => set !== null);
    const [columns, keys, indexes, candidates] = padSets(asResultViews(raw), 4);
    if (columns === undefined || columns.rows.length === 0) {
      const schemas = candidates === undefined ? [] : stringField(toObjects(candidates), "schema");
      if (schemas.length > 1) {
        throw notVisible(
          `${database} has a table or view named ${name} in schemas ${schemas.join(", ")}; pass schema`,
        );
      }
      throw notVisible(
        `${database} has no table or view named ${displayName(schema, name)} that this login can see`,
      );
    }
    return {
      columns: toObjects(columns),
      keys: keys === undefined ? [] : toObjects(keys),
      indexes: indexes === undefined ? [] : toObjects(indexes),
      truncated: anyTruncated(present),
    };
  },
});
