import { OutcomeError, toJson } from "../core/outcomes.ts";
import { type DriverConnection, DriverError } from "./driver.ts";

export interface StatementRequest {
  readonly sql: string;
  readonly params?: Readonly<Record<string, string | undefined>> | undefined;
  readonly batch?: boolean | undefined;
  readonly shouldContinue?: ((result: StatementResult) => boolean) | undefined;
  readonly onStopSql?: string | undefined;
}

export interface StatementResult {
  columns: string[];
  rows: unknown[][];
  truncated: boolean;
  truncatedBy?: "rows" | "chars" | undefined;
}

export interface CharBound {
  readonly max: number;
  readonly envelope: (columns: readonly string[]) => number;
}

export interface RunState {
  sent: boolean;
  capped: boolean;
  timedOut: boolean;
  cancelled: boolean;
  stmtIdx: number;
}

function createCollector(options: {
  readonly rowCap: number;
  readonly environment: string;
  readonly charBound: CharBound | undefined;
  readonly onCap: () => void;
}) {
  const result: StatementResult = { columns: [], rows: [], truncated: false };
  let usedChars = 0;
  let maxChars = Number.POSITIVE_INFINITY;
  let rowError: OutcomeError | undefined;

  const truncate = (by: "rows" | "chars"): void => {
    result.truncated = true;
    result.truncatedBy = by;
    options.onCap();
  };

  return {
    result,
    getError: () => rowError,
    onColumns(columns: string[]): void {
      result.columns = columns;
      if (options.charBound !== undefined) {
        maxChars = options.charBound.max - options.charBound.envelope(columns);
        if (maxChars < 0) {
          rowError = new OutcomeError(
            `${options.environment}: column names exceed limits.maxResultChars (${options.charBound.max})`,
            {
              code: "result-too-wide",
              phase: "execute",
              environment: options.environment,
              sent: true,
            },
          );
          options.onCap();
        }
      }
    },
    onRow(values: unknown[]): void {
      if (result.truncated || rowError !== undefined) {
        return;
      }
      if (result.rows.length >= options.rowCap) {
        truncate("rows");
        return;
      }
      const row = values.map(toJson);
      const chars = JSON.stringify(row).length + (result.rows.length > 0 ? 1 : 0);
      if (usedChars + chars > maxChars) {
        truncate("chars");
        return;
      }
      usedChars += chars;
      result.rows.push(row);
    },
  };
}

export function createSlotLimiter(poolMax: number, environment: string, now: () => number) {
  let active = 0;
  const queue: Array<() => void> = [];

  return {
    acquire(deadline: number, signal?: AbortSignal): Promise<void> {
      if (active < poolMax) {
        active += 1;
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        const wake = (): void => {
          cleanup();
          active += 1;
          resolve();
        };
        const remove = (): void => {
          const idx = queue.indexOf(wake);
          if (idx >= 0) {
            queue.splice(idx, 1);
          }
        };
        const timer = setTimeout(
          () => {
            remove();
            reject(
              new OutcomeError(`${environment}: all connections are busy`, {
                code: "busy",
                phase: "queue",
                environment,
              }),
            );
          },
          Math.max(0, deadline - now()),
        );
        timer.unref?.();
        const onAbort = (): void => {
          remove();
          reject(
            new OutcomeError(`${environment}: cancelled while queued`, {
              code: "failed-before-send",
              phase: "queue",
              environment,
            }),
          );
        };
        const cleanup = (): void => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        queue.push(wake);
      });
    },
    release(): void {
      active = Math.max(0, active - 1);
      queue.shift()?.();
    },
  };
}

export async function runStatementStep(
  connection: DriverConnection,
  req: StatementRequest,
  context: {
    readonly rowCap: number;
    readonly environment: string;
    readonly charBound: CharBound | undefined;
    readonly state: RunState;
  },
): Promise<StatementResult> {
  const collector = createCollector({
    rowCap: context.rowCap,
    environment: context.environment,
    charBound: context.charBound,
    onCap: () => {
      context.state.capped = true;
      connection.cancel();
    },
  });
  try {
    await connection.runBatch(req.sql, {
      statement: !req.batch,
      params: req.params,
      onColumns: collector.onColumns,
      onRow: collector.onRow,
    });
  } catch (error) {
    const rowErr = collector.getError();
    if (rowErr !== undefined) {
      throw rowErr;
    }
    const expectedCancel =
      collector.result.truncated &&
      !context.state.timedOut &&
      !context.state.cancelled &&
      error instanceof DriverError &&
      error.kind === "cancel";
    if (!expectedCancel) {
      throw error;
    }
  }
  const rowErr = collector.getError();
  if (rowErr !== undefined) {
    throw rowErr;
  }
  return collector.result;
}
