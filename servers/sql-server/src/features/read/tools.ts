import { effectiveSettings } from "../../kernel/config/defaults.ts";
import type { EnvironmentBinding, LimitsConfig } from "../../kernel/config/types.ts";
import { ToolInputError } from "../../kernel/policy/refusals.ts";
import { isSemicolon, tokenizeOrRefuse } from "../../kernel/policy/statement.ts";
import {
  databaseProperty,
  environmentProperty,
  MAX_RESULT_SIZE_CHARS,
  nonEmptyString,
  RESULT_SIZE_CHARS_LIMIT,
  type ToolEntry,
} from "../../kernel/policy/tool-registry.ts";
import type { Session } from "../../kernel/session/session.ts";
import { checkStatement } from "./statement.ts";

interface QueryCallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
  readonly maxChars?: number | undefined;
}

interface QueryResult {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
  readonly rowCount: number;
  readonly truncated: boolean;
  readonly truncatedBy?: "rows" | "chars";
}

export interface ReadOperations {
  query(
    request: { readonly database: string; readonly sql: string },
    options?: QueryCallOptions,
  ): Promise<QueryResult>;
}

interface QueryToolInput {
  readonly executor: ReadOperations;
  readonly binding: EnvironmentBinding;
  readonly database: string;
  readonly args: { readonly sql: string };
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
}

export const READ_TOOLS: readonly ToolEntry[] = [
  {
    definition: {
      name: "query",
      title: "Run one read query",
      description:
        "Runs one read statement: a single SELECT, optionally led by WITH. Any other statement, a batch, " +
        "SELECT ... INTO, an OPTION clause, OPENROWSET, OPENQUERY, OPENDATASOURCE, lock-holding table hints, " +
        "character-conversion calls (CHAR, NCHAR and ASCII outside a type), the HOST_NAME and USER_NAME calls, " +
        "and @@ globals other than @@SERVERNAME, @@VERSION and @@SPID are refused. " +
        "Returns columns, rows, rowCount and truncated: rows stop at the environment's row cap with truncated true, " +
        "and a call that runs past the environment's request timeout is cancelled and returns an error. " +
        "describe_environments gives both limits.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["sql"],
        properties: {
          sql: nonEmptyString("The SELECT statement to run."),
          environment: environmentProperty,
          database: databaseProperty,
        },
      },
      annotations: { readOnlyHint: true },
      _meta: { [MAX_RESULT_SIZE_CHARS]: RESULT_SIZE_CHARS_LIMIT },
    },
    statementClass: "read",
    handler: async (input) => {
      const { executor, binding, database, args, signal, startedAt } =
        input as unknown as QueryToolInput;
      let { sql } = args;
      const { maxStatementChars } = binding.limits;
      if (maxStatementChars !== undefined && sql.length > maxStatementChars) {
        throw new ToolInputError(
          `the statement holds ${sql.length} characters, more than limits.maxStatementChars (${maxStatementChars})`,
          { code: "statement-too-long", environment: binding.environment },
        );
      }
      if (binding.read.validate) {
        const verdict = checkStatement(sql);
        if (!verdict.ok) {
          throw new ToolInputError(`the reject list refused the statement: ${verdict.reason}`, {
            code: "statement-refused",
            environment: binding.environment,
          });
        }
        sql = appendQueryHints(sql, binding.limits);
      }
      const { maxResultChars } = effectiveSettings(binding).limits;
      const result = await executor.query(
        { database, sql },
        { signal, startedAt, maxChars: maxResultChars },
      );
      return result.truncated && result.truncatedBy === undefined
        ? { ...result, truncatedBy: "rows" }
        : result;
    },
  },
];

function appendQueryHints(
  sql: string,
  { maxDop, maxGrantPercent }: Pick<LimitsConfig, "maxDop" | "maxGrantPercent"> = {},
): string {
  const hints = [
    ...(maxDop === undefined ? [] : [`MAXDOP ${maxDop}`]),
    ...(maxGrantPercent === undefined ? [] : [`MAX_GRANT_PERCENT = ${maxGrantPercent}`]),
  ];
  if (hints.length === 0) {
    return sql;
  }
  const tokenized = tokenizeOrRefuse(sql, { strict: true, offsets: true });
  if ("refusal" in tokenized) {
    return sql;
  }
  const last = tokenized.tokens.findLast((t) => !isSemicolon(t));
  const end = last?.end ?? sql.length;
  return `${sql.slice(0, end)}\nOPTION (${hints.join(", ")})`;
}

export const readOperations = (session: Session): ReadOperations => ({
  async query({ database, sql }, { signal, startedAt, maxChars } = {}) {
    const charBound =
      maxChars === undefined
        ? undefined
        : {
            max: maxChars,
            envelope: (columns: readonly string[]) =>
              JSON.stringify({
                columns,
                rows: [],
                rowCount: Number.MAX_SAFE_INTEGER,
                truncated: true,
                truncatedBy: "chars",
              }).length,
          };
    const [result] = await session.run(database, [{ sql }], { signal, startedAt, charBound });
    const rows = result?.rows ?? [];
    return {
      columns: result?.columns ?? [],
      rows,
      rowCount: rows.length,
      truncated: Boolean(result?.truncated),
      ...(result?.truncatedBy === "chars" ? { truncatedBy: "chars" } : {}),
    };
  },
});
