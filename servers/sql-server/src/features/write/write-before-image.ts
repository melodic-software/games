import { OutcomeError } from "../../kernel/policy/outcomes.ts";
import { ToolInputError } from "../../kernel/policy/refusals.ts";
import type { Session } from "../../kernel/session/session.ts";
import type { ResolvedStatement, StatementResult } from "../../kernel/session/session-collector.ts";
import {
  BEFORE_IMAGE_VAR,
  beforeImageColumns,
  beforeImageMarkerColumn,
  COMMIT_BATCH,
  DESCRIBE_TARGET_COLUMNS,
  type DescribedColumn,
  MAX_DESCRIBE_COLUMNS,
  ROLLBACK_BATCH,
  type WriteKind,
  writeBatchWithBeforeImage,
} from "./sql.ts";
import {
  asWriteError,
  type BeforeImageOption,
  type CapturedBeforeImageData,
  failed,
  interpretVerdictOutcome,
  isTrue,
  isVerdictColumns,
  type SavedBeforeImage,
  savedFields,
  unknown,
  type WriteCallOptions,
  type WriteOutcomeResult,
  type WriteRequest,
} from "./write-outcomes.ts";

interface CaptureState {
  describedColumns: readonly DescribedColumn[];
  markerCol: string;
  saved: SavedBeforeImage | undefined;
  saveError: unknown;
  rolledBackForSave: boolean;
  captureMissing: boolean;
}

function extractCapturedRows(
  capturedSet: {
    readonly columns: readonly string[];
    readonly rows: readonly (readonly unknown[])[];
  },
  fallbackColumns: readonly DescribedColumn[],
  withAction: boolean,
): CapturedBeforeImageData {
  const unmarkedColumns = capturedSet.columns.slice(1);
  const unmarkedRows = capturedSet.rows.map((row) => row.slice(1));
  if (!withAction) {
    return {
      columns: unmarkedColumns.length ? unmarkedColumns : fallbackColumns.map(({ name }) => name),
      rows: unmarkedRows,
    };
  }
  const hasActionCol = unmarkedColumns.length > fallbackColumns.length;
  return {
    columns: hasActionCol ? unmarkedColumns.slice(1) : fallbackColumns.map(({ name }) => name),
    rows: hasActionCol ? unmarkedRows.map((row) => row.slice(1)) : unmarkedRows,
    actions: hasActionCol ? unmarkedRows.map((row) => row[0]) : [],
  };
}

function findVerdict(writeResult: StatementResult | null | undefined) {
  const resultSets = writeResult?.sets ?? [];
  const verdictIndex = resultSets.findLastIndex((set) => isVerdictColumns(set.columns));
  const verdict = verdictIndex >= 0 ? resultSets[verdictIndex]?.rows.at(-1) : undefined;
  return { resultSets, verdictIndex, verdict };
}

function resolveWriteBatchStep(
  previous: readonly (StatementResult | null)[],
  state: CaptureState,
  request: {
    readonly expectedRows: number;
    readonly kind: WriteKind;
    readonly unapproved: boolean;
    readonly beforeImage: BeforeImageOption;
  },
): ResolvedStatement {
  const described = beforeImageColumns(previous[0]?.rows);
  if (!described.ok) {
    throw new OutcomeError(described.reason, { code: described.outcome, sent: false });
  }
  state.describedColumns = described.columns;
  state.markerCol = beforeImageMarkerColumn(state.describedColumns);
  const statementWithOutput = request.beforeImage.outputSql(BEFORE_IMAGE_VAR);
  return {
    sql: writeBatchWithBeforeImage(
      statementWithOutput,
      request.expectedRows,
      request.kind,
      state.describedColumns,
      { unapproved: request.unapproved },
    ),
    batch: true,
    multiSet: true,
    keepSet: (columns) => columns[0] === state.markerCol || isVerdictColumns(columns),
    rowLimit: request.expectedRows + 2,
    trackSent: true,
  };
}

async function resolveFinalizeStep(
  previous: readonly (StatementResult | null)[],
  state: CaptureState,
  beforeImage: BeforeImageOption,
): Promise<ResolvedStatement> {
  const { resultSets, verdictIndex, verdict } = findVerdict(previous[1]);
  if (verdict?.length !== 3) {
    return { sql: ROLLBACK_BATCH, batch: true };
  }
  if (!isTrue(verdict[0])) {
    return { sql: COMMIT_BATCH, batch: true };
  }
  const candidate = verdictIndex > 0 ? resultSets[verdictIndex - 1] : undefined;
  if (candidate?.columns[0] !== state.markerCol) {
    state.captureMissing = true;
    return { sql: ROLLBACK_BATCH, batch: true };
  }
  const captured = extractCapturedRows(candidate, state.describedColumns, beforeImage.withAction);
  try {
    state.saved = await beforeImage.save(captured);
  } catch (error: unknown) {
    state.saveError = error;
    state.rolledBackForSave = true;
    return { sql: ROLLBACK_BATCH, batch: true };
  }
  return { sql: COMMIT_BATCH, batch: true };
}

function interpretCaptureFailure(
  state: CaptureState,
  finalized: unknown,
): WriteOutcomeResult | undefined {
  if (state.captureMissing) {
    return isTrue(finalized)
      ? {
          outcome: "audit-unavailable",
          error: new ToolInputError(
            "the write batch returned no before-image result set, so the write was rolled back",
            { code: "audit-unavailable" },
          ),
        }
      : {
          outcome: "unknown",
          error: unknown(
            "the write batch returned no before-image result set and whether the rollback finished is not known",
          ),
        };
  }
  if (!state.rolledBackForSave) {
    return undefined;
  }
  const saveMessage = asWriteError(state.saveError).message;
  return isTrue(finalized)
    ? {
        outcome: "audit-unavailable",
        error: new ToolInputError(
          `the before-image could not be saved, so the write was rolled back: ${typeof saveMessage === "string" ? saveMessage : "unknown failure"}`,
          { code: "audit-unavailable" },
        ),
      }
    : {
        outcome: "unknown",
        error: unknown(
          "saving the before-image failed and whether the rollback finished is not known",
          state.saveError,
        ),
      };
}

function interpretBeforeImageOutcome(
  sets: readonly (StatementResult | null)[],
  state: CaptureState,
  expectedRows: number,
): WriteOutcomeResult {
  if (sets[0]?.truncated) {
    return {
      outcome: "refused",
      error: new OutcomeError(
        `cannot capture before-images: the target has more than ${MAX_DESCRIBE_COLUMNS} columns; nothing was sent`,
        { code: "refused", sent: false },
      ),
    };
  }
  const writeResult = sets[1];
  const finalizeSet = sets[2];
  if (writeResult?.truncated) {
    return {
      outcome: "unknown",
      error: unknown(
        "the write batch returned more rows than the row cap, so its verdict was not read",
      ),
    };
  }
  const { verdict } = findVerdict(writeResult);
  const finalized = finalizeSet?.rows.at(-1)?.[0];
  const captureFailure = interpretCaptureFailure(state, finalized);
  if (captureFailure !== undefined) {
    return captureFailure;
  }
  if (verdict?.length !== 3 || finalized === undefined) {
    return {
      outcome: "unknown",
      ...savedFields(state.saved),
      error: unknown("the write batch returned no verdict"),
    };
  }
  return interpretVerdictOutcome(verdict, finalized, expectedRows, state.saved);
}

export async function runBeforeImageWrite(
  session: Session,
  request: Omit<WriteRequest, "beforeImage" | "unapproved"> & {
    readonly unapproved: boolean;
    readonly beforeImage: BeforeImageOption;
  },
  options: WriteCallOptions,
): Promise<WriteOutcomeResult> {
  const { database, sql, expectedRows, beforeImage } = request;
  const state: CaptureState = {
    describedColumns: [],
    markerCol: "",
    saved: undefined,
    saveError: undefined,
    rolledBackForSave: false,
    captureMissing: false,
  };
  let sets: (StatementResult | null)[];
  try {
    sets = await session.run(
      database,
      [
        {
          sql: DESCRIBE_TARGET_COLUMNS,
          params: { tsql: beforeImage.probeSql },
          batch: false,
          rowLimit: MAX_DESCRIBE_COLUMNS,
          trackSent: false,
        },
        { hashText: sql, resolve: (previous) => resolveWriteBatchStep(previous, state, request) },
        { resolve: (previous) => resolveFinalizeStep(previous, state, beforeImage) },
      ],
      { ...options, holdAfterSend: true },
    );
  } catch (error: unknown) {
    if (asWriteError(error).cancelled) {
      throw error;
    }
    return failed(error, { writeStatementIndex: 1, saved: state.saved });
  }
  return interpretBeforeImageOutcome(sets, state, expectedRows);
}
