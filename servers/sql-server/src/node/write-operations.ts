import { PREVIEW_CASCADES, PREVIEW_TRIGGERS } from "../core/catalog-sql.ts";
import {
  COMMIT_BATCH,
  type DmlKind,
  GUARD_REFUSALS,
  ROLLBACK_BATCH,
  writeBatch,
} from "../core/framing.ts";
import { OutcomeError } from "../core/outcomes.ts";
import {
  anyTruncated,
  displayName,
  type NamedTarget,
  runNamedQueries,
  toRecords,
} from "./read-operations.ts";
import type { SqlSession, StatementResult } from "./session.ts";

const isTrue = (value: unknown): boolean => value === 1 || value === true;

const lastRowOf = (result: StatementResult | undefined): unknown[] | undefined =>
  (result?.resultSets.at(-1) ?? result)?.rows.at(-1);

function isMatchedVerdict(result: StatementResult, expectedRows: number): boolean {
  if (result.truncated) {
    return false;
  }
  const verdict = lastRowOf(result);
  return verdict?.length === 2 && isTrue(verdict[0]) && Number(verdict[1]) === expectedRows;
}

export async function runPreviewWrite(
  session: SqlSession,
  target: NamedTarget,
  signal?: AbortSignal,
): Promise<{
  readonly table: string;
  readonly cascades: Array<Record<string, unknown>>;
  readonly triggers: Array<Record<string, unknown>>;
  readonly truncated: boolean;
}> {
  const sets = await runNamedQueries(session, target, [PREVIEW_CASCADES, PREVIEW_TRIGGERS], signal);
  const reached = toRecords(sets[0]);
  const found = reached.find((row) => row["depth"] === 0);
  if (found === undefined) {
    throw new OutcomeError(
      `${target.database} has no table named ${displayName(target.schema, target.name)} visible to this login`,
      {
        code: "server-error",
        phase: "execute",
        environment: session.binding.environment,
        sent: true,
      },
    );
  }
  return {
    table: String(found["table"] ?? displayName(target.schema, target.name)),
    cascades: reached.filter((row) => Number(row["depth"]) > 0),
    triggers: toRecords(sets[1]),
    truncated: anyTruncated(sets),
  };
}

export type WriteResult =
  | { readonly outcome: "committed"; readonly rowCount: number }
  | {
      readonly outcome: string;
      readonly rowCount?: number | undefined;
      readonly error: OutcomeError;
    };

function classifyWriteError(error: unknown, environment: string): WriteResult {
  if (error instanceof OutcomeError) {
    if (!error.sent) {
      return { outcome: error.code, error };
    }
    if (error.statementIndex === 0 && error.code === "server-error") {
      if (error.number === GUARD_REFUSALS.insteadOf.number) {
        return {
          outcome: "refused",
          error: new OutcomeError(
            "enabled INSTEAD OF trigger detected for this DML action; write refused and nothing changed",
            { code: "refused", environment, sent: true },
          ),
        };
      }
      if (error.number === GUARD_REFUSALS.linkedServer.number) {
        return {
          outcome: "refused",
          error: new OutcomeError(
            "linked server detected; unapproved writes are refused and nothing changed",
            { code: "refused", environment, sent: true },
          ),
        };
      }
    }
    return {
      outcome: "unknown",
      error: new OutcomeError(
        `write failed after send (${error.message}); whether it committed is unknown`,
        { code: "unknown", environment, sent: true, cause: error },
      ),
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    outcome: "unknown",
    error: new OutcomeError(`write failed (${message}); whether it committed is unknown`, {
      code: "unknown",
      environment,
      sent: true,
      cause: error,
    }),
  };
}

export async function runWrite(
  session: SqlSession,
  input: {
    readonly database: string;
    readonly statement: string;
    readonly expectedRows: number;
    readonly kind: DmlKind;
    readonly unapproved: boolean;
  },
  signal?: AbortSignal,
): Promise<WriteResult> {
  const env = session.binding.environment;
  let sets: StatementResult[];
  try {
    sets = await session.run(
      input.database,
      [
        {
          sql: writeBatch(input.statement, input.expectedRows, input.kind, {
            unapproved: input.unapproved,
          }),
          batch: true,
          shouldContinue: (result) => isMatchedVerdict(result, input.expectedRows),
          onStopSql: ROLLBACK_BATCH,
        },
        { sql: COMMIT_BATCH, batch: true },
      ],
      { signal, holdAfterSend: true },
    );
  } catch (error) {
    return classifyWriteError(error, env);
  }
  const [verdictSet, commitSet] = sets;
  if (verdictSet?.truncated) {
    return {
      outcome: "unknown",
      error: new OutcomeError(
        "write batch exceeded row cap before verdict; whether it committed is unknown",
        { code: "unknown", environment: env, sent: true },
      ),
    };
  }
  const verdict = lastRowOf(verdictSet);
  if (verdict?.length !== 2) {
    return {
      outcome: "unknown",
      error: new OutcomeError("write batch returned no verdict; whether it committed is unknown", {
        code: "unknown",
        environment: env,
        sent: true,
      }),
    };
  }
  const matched = isTrue(verdict[0]);
  const affected = Number(verdict[1]);
  const didCommit = isTrue(lastRowOf(commitSet)?.[0]);
  if (matched && affected === input.expectedRows && didCommit) {
    return { outcome: "committed", rowCount: affected };
  }
  if (!matched && !didCommit) {
    return {
      outcome: "rolled-back-count-mismatch",
      rowCount: affected,
      error: new OutcomeError(
        `rolled back: statement affected ${affected} rows, expected ${input.expectedRows}`,
        { code: "rolled-back-count-mismatch", environment: env, sent: true },
      ),
    };
  }
  return {
    outcome: "unknown",
    error: new OutcomeError("verdict and COMMIT disagreed; whether it committed is unknown", {
      code: "unknown",
      environment: env,
      sent: true,
    }),
  };
}
