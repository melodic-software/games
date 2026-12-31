import { OutcomeError } from "../policy/outcomes.ts";
import { toJson } from "../policy/values.ts";

interface CollectedSet {
  columns: readonly string[];
  rows: unknown[][];
}

export interface StatementResult {
  columns: readonly string[];
  rows: unknown[][];
  truncated: boolean;
  truncatedBy?: "rows" | "chars";
  sets?: CollectedSet[];
}

export interface CharBound {
  readonly max: number;
  envelope(columns: readonly string[]): number;
}

export interface ResolvedStatement {
  readonly sql: string;
  readonly params?: Readonly<Record<string, unknown>> | undefined;
  readonly batch?: boolean | undefined;
  readonly multiSet?: boolean | undefined;
  readonly keepSet?: ((columns: readonly string[]) => boolean) | undefined;
  readonly rowLimit?: number | undefined;
  readonly trackSent?: boolean | undefined;
  readonly hashText?: string | undefined;
}

interface DeferredStatement {
  readonly sql?: string | undefined;
  readonly hashText?: string | undefined;
  resolve(
    results: readonly (StatementResult | null)[],
  ): Promise<ResolvedStatement | null | undefined> | ResolvedStatement | null | undefined;
}

export type StatementEntry = ResolvedStatement | DeferredStatement;

export interface RunState {
  timedOut: boolean;
  cancelled: boolean;
  sent: boolean;
  capped: boolean;
  statement: number | undefined;
  rowError: unknown;
}

export interface CollectorContext {
  readonly index: number;
  readonly state: RunState;
  readonly charBound?: CharBound | undefined;
  readonly cancel: () => void;
  readonly rowCap: number;
  readonly environment: string;
}

export interface StatementCollector {
  readonly result: StatementResult;
  readonly onColumns: (columns: readonly string[]) => void;
  readonly onRow: (values: readonly unknown[]) => void;
}

export function makeStatementCollector(
  resolved: ResolvedStatement,
  context: CollectorContext,
): StatementCollector {
  const { multiSet = false, keepSet, rowLimit = context.rowCap } = resolved;
  const { index, state, charBound, cancel, environment } = context;
  const sets: CollectedSet[] | undefined = multiSet ? [] : undefined;
  const result: StatementResult = {
    columns: [],
    rows: [],
    truncated: false,
    ...(sets === undefined ? {} : { sets }),
  };
  let truncated = false;
  let currentSet: CollectedSet | undefined;
  let keeping = !multiSet || keepSet === undefined;
  let used = 0;
  let limit = Number.POSITIVE_INFINITY;

  const recordColumns = (columns: readonly string[]): void => {
    if (!multiSet) {
      result.columns = columns;
      return;
    }
    keeping = keepSet === undefined || keepSet(columns);
    if (keeping) {
      result.columns = columns;
      currentSet = { columns, rows: [] };
      sets?.push(currentSet);
    } else {
      currentSet = undefined;
    }
  };

  const truncateBy = (truncatedBy: "rows" | "chars"): void => {
    truncated = true;
    result.truncated = true;
    result.truncatedBy = truncatedBy;
    state.capped = true;
    cancel();
  };

  const appendRow = (row: unknown[]): void => {
    if (multiSet) {
      if (currentSet === undefined) {
        currentSet = { columns: [], rows: [] };
        sets?.push(currentSet);
      }
      currentSet.rows.push(row);
    }
    result.rows.push(row);
  };

  const recordRow = (values: readonly unknown[]): void => {
    try {
      const row = values.map(toJson);
      const chars = JSON.stringify(row).length + (result.rows.length > 0 ? 1 : 0);
      if (used + chars > limit) {
        truncateBy("chars");
        return;
      }
      used += chars;
      appendRow(row);
    } catch (error) {
      state.rowError = error;
      state.capped = true;
      cancel();
    }
  };

  const onColumns = (columns: readonly string[]): void => {
    recordColumns(columns);
    if (index === 0 && charBound !== undefined) {
      limit = charBound.max - charBound.envelope(columns);
    }
    if (limit < 0 && !state.rowError && charBound !== undefined) {
      state.rowError = new OutcomeError(
        `${environment}: the result's column names alone take more than limits.maxResultChars (${charBound.max}), so no row was read`,
        { code: "result-too-wide", phase: "execute", environment, sent: true },
      );
      state.capped = true;
      cancel();
    }
  };

  const onRow = (values: readonly unknown[]): void => {
    if (truncated || state.rowError || (multiSet && !keeping)) {
      return;
    }
    if (result.rows.length >= rowLimit) {
      truncateBy("rows");
      return;
    }
    recordRow(values);
  };

  return { result, onColumns, onRow };
}
