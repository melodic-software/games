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
import { COMMIT_BATCH, PREVIEW_CASCADES, PREVIEW_TRIGGERS, writeBatch } from "./sql.ts";
import { runBeforeImageWrite } from "./write-before-image.ts";
import {
  failed,
  interpretVerdictOutcome,
  unknown,
  type WriteCallOptions,
  type WriteOutcomeResult,
  type WriteRequest,
} from "./write-outcomes.ts";

interface PreviewWriteResult {
  readonly table: unknown;
  readonly cascades: Record<string, unknown>[];
  readonly triggers: Record<string, unknown>[];
  readonly truncated: boolean;
}

export interface PreviewOperations {
  previewWrite(
    request: {
      readonly database: string;
      readonly schema?: string | undefined;
      readonly name: string;
    },
    options?: WriteCallOptions,
  ): Promise<PreviewWriteResult>;
}

export interface WriteOperations {
  write(request: WriteRequest, options?: WriteCallOptions): Promise<WriteOutcomeResult>;
}

const asResultViews = (
  sets: readonly (ResultSetView | null)[],
): readonly (ResultSetView | undefined)[] => sets.map((set) => set ?? undefined);

const isCancelled = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  Boolean((error as { readonly cancelled?: unknown }).cancelled);

export const previewOperations = (session: Session): PreviewOperations => ({
  async previewWrite({ database, schema, name }, { signal, startedAt } = {}) {
    const params = { schema, name };
    const raw = await session.run(
      database,
      [
        { sql: PREVIEW_CASCADES, params },
        { sql: PREVIEW_TRIGGERS, params },
      ],
      { signal, startedAt },
    );
    const present = raw.filter((set): set is StatementResult => set !== null);
    const [reached, triggers] = padSets(asResultViews(raw), 2);
    const tables = reached === undefined ? [] : toObjects(reached);
    const target = tables.find((row) => row.depth === 0);
    if (target === undefined) {
      throw notVisible(
        `${database} has no table named ${displayName(schema, name)} that this login can see`,
      );
    }
    return {
      table: target.table,
      cascades: tables.filter((row) => Number(row.depth) > 0),
      triggers: triggers === undefined ? [] : toObjects(triggers),
      truncated: anyTruncated(present),
    };
  },
});

async function runPlainWrite(
  session: Session,
  {
    database,
    sql,
    expectedRows,
    kind,
    unapproved,
  }: Omit<WriteRequest, "beforeImage" | "unapproved"> & { readonly unapproved: boolean },
  options: WriteCallOptions,
): Promise<WriteOutcomeResult> {
  let sets: (StatementResult | null)[];
  try {
    sets = await session.run(
      database,
      [
        { sql: writeBatch(sql, expectedRows, kind, { unapproved }), batch: true },
        { sql: COMMIT_BATCH, batch: true },
      ],
      { ...options, holdAfterSend: true },
    );
  } catch (error: unknown) {
    if (isCancelled(error)) {
      throw error;
    }
    return failed(error);
  }
  const [verdictSet, commitSet] = sets;
  if (verdictSet?.truncated) {
    return {
      outcome: "unknown",
      error: unknown(
        "the write batch returned more rows than the row cap, so its verdict was not read",
      ),
    };
  }
  const verdict = verdictSet?.rows.at(-1);
  const committed = commitSet?.rows.at(-1)?.[0];
  if (verdict?.length !== 2 || committed === undefined) {
    return { outcome: "unknown", error: unknown("the write batch returned no verdict") };
  }
  return interpretVerdictOutcome(verdict, committed, expectedRows, undefined);
}

export const writeOperations = (session: Session): WriteOperations => ({
  async write(
    { database, sql, expectedRows, kind, unapproved = false, beforeImage },
    { signal, startedAt } = {},
  ) {
    const options = { signal, startedAt };
    if (beforeImage === undefined) {
      return runPlainWrite(session, { database, sql, expectedRows, kind, unapproved }, options);
    }
    return runBeforeImageWrite(
      session,
      { database, sql, expectedRows, kind, unapproved, beforeImage },
      options,
    );
  },
});
