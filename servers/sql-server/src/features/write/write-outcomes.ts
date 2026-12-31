import { type OutcomeCode, OutcomeError } from "../../kernel/policy/outcomes.ts";
import type { ToolInputError } from "../../kernel/policy/refusals.ts";
import { GUARD_REFUSALS, VERDICT_MARKER_COLUMN, type WriteKind } from "./sql.ts";
import type { BeforeImageCapturePlan } from "./statement.ts";

export interface SavedBeforeImage {
  readonly file: string;
  readonly rowCount: number;
}

export interface CapturedBeforeImageData {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
  readonly actions?: readonly unknown[];
}

export interface BeforeImageOption extends BeforeImageCapturePlan {
  save(captured: CapturedBeforeImageData): Promise<SavedBeforeImage>;
}

export interface WriteRequest {
  readonly database: string;
  readonly sql: string;
  readonly expectedRows: number;
  readonly kind: WriteKind;
  readonly unapproved?: boolean | undefined;
  readonly beforeImage?: BeforeImageOption | undefined;
}

export interface WriteCallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
}

export type WriteOutcomeResult =
  | {
      readonly outcome: "committed";
      readonly rowCount: number;
      readonly beforeImage?: string;
      readonly beforeImageRows?: number;
    }
  | {
      readonly outcome: OutcomeCode | "audit-unavailable";
      readonly rowCount?: number;
      readonly beforeImage?: string;
      readonly beforeImageRows?: number;
      readonly error: OutcomeError | ToolInputError;
    };

export interface WriteErrorShape {
  readonly cancelled?: unknown;
  readonly sent?: unknown;
  readonly statement?: unknown;
  readonly outcome?: unknown;
  readonly number?: unknown;
  readonly message?: unknown;
}

export const isTrue = (value: unknown): boolean =>
  value === 1 || (typeof value === "boolean" && value);

export const unknown = (message: string, cause?: unknown): OutcomeError =>
  new OutcomeError(`${message}, so whether the write committed is not known`, {
    code: "unknown",
    sent: true,
    cause,
  });

export const isVerdictColumns = (columns: readonly string[]): boolean =>
  Array.isArray(columns) &&
  columns.length === 3 &&
  columns[0] === "matched" &&
  columns[1] === "affected" &&
  columns[2] === VERDICT_MARKER_COLUMN;

const REFUSED = new Map([
  [
    GUARD_REFUSALS.insteadOf,
    "the database has an enabled INSTEAD OF trigger for the statement's action, which could run in place of it, so the server cannot bound the write; nothing changed",
  ],
  [
    GUARD_REFUSALS.linkedServer,
    "the server has a linked server, so a write that runs without approval is refused; nothing changed. Run it from a registration without --no-approval",
  ],
]);

export const asWriteError = (error: unknown): WriteErrorShape =>
  typeof error === "object" && error !== null ? (error as WriteErrorShape) : {};

const guardRefusal = (error: WriteErrorShape, writeStatementIndex = 0): string | undefined =>
  [...REFUSED].find(
    ([{ number, text }]) =>
      error.statement === writeStatementIndex &&
      error.outcome === "server-error" &&
      error.number === number &&
      error.message === text,
  )?.[1];

export const savedFields = (
  saved: SavedBeforeImage | undefined,
): { readonly beforeImage?: string; readonly beforeImageRows?: number } =>
  saved === undefined ? {} : { beforeImage: saved.file, beforeImageRows: saved.rowCount };

export function failed(
  error: unknown,
  {
    writeStatementIndex = 0,
    saved,
  }: { readonly writeStatementIndex?: number; readonly saved?: SavedBeforeImage | undefined } = {},
): WriteOutcomeResult {
  const shape = asWriteError(error);
  if (!shape.sent) {
    if (error instanceof OutcomeError) {
      return { outcome: error.code, error };
    }
    return {
      outcome: "failed-before-send",
      error: new OutcomeError(`nothing was sent: ${String(shape.message)}`, {
        code: "failed-before-send",
        cause: error,
      }),
    };
  }
  const refused = guardRefusal(shape, writeStatementIndex);
  if (refused !== undefined) {
    return {
      outcome: "refused",
      error: new OutcomeError(refused, { code: "refused", sent: true }),
    };
  }
  return {
    outcome: "unknown",
    ...savedFields(saved),
    error: unknown(`the write was sent and then failed: ${String(shape.message)}`, error),
  };
}

export function interpretVerdictOutcome(
  verdict: readonly unknown[],
  finalized: unknown,
  expectedRows: number,
  saved: SavedBeforeImage | undefined,
): WriteOutcomeResult {
  const affected = Number(verdict[1]);
  if (isTrue(verdict[0]) && isTrue(finalized)) {
    return { outcome: "committed", rowCount: affected, ...savedFields(saved) };
  }
  if (!isTrue(verdict[0]) && !isTrue(finalized)) {
    const message = `rolled back: the statement affected ${affected} rows, not the expected ${expectedRows}`;
    return {
      outcome: "rolled-back-count-mismatch",
      rowCount: affected,
      error: new OutcomeError(message, { code: "rolled-back-count-mismatch", sent: true }),
    };
  }
  return {
    outcome: "unknown",
    ...savedFields(saved),
    error: unknown("the verdict and the COMMIT round trip disagree"),
  };
}
