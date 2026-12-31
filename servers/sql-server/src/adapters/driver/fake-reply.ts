import { DriverError, type DriverErrorOptions } from "../../kernel/session/driver-error.ts";
import type { DriverConnection, DriverTarget } from "../../kernel/session/pool-types.ts";
import type { TediousModule } from "./tedious-config.ts";

export type FakeConnectFailure = DriverError | (DriverErrorOptions & { readonly message?: string });

interface FakeAnswerContext {
  readonly batch: boolean;
  readonly connection: FakeDriverConnection;
  readonly params?: Readonly<Record<string, unknown>> | undefined;
}

export interface FakeDriverOptions {
  readonly rows?: FakeRowSet;
  readonly hang?: boolean;
  readonly connectHang?: boolean | ((attempts: number, target: Partial<DriverTarget>) => boolean);
  readonly connectError?:
    | FakeConnectFailure
    | ((attempts: number, target: Partial<DriverTarget>) => FakeConnectFailure | undefined);
  readonly answer?: (sql: string, context: FakeAnswerContext) => FakeReply;
  readonly lossAfterSend?: (sql: string) => boolean;
  readonly trancount?: number;
  readonly closeThrows?: unknown;
}

export interface FakeDriverConnection extends DriverConnection {
  readonly id: number;
  readonly target: Partial<DriverTarget>;
  emitError(): void;
}

export interface FakeDriverState {
  trancount: number;
  open: number;
  maxOpen: number;
  readonly connections: FakeDriverConnection[];
}

export interface FakeDriver {
  readonly log: Record<string, unknown>[];
  readonly state: FakeDriverState;
  connects(): number;
  attempts(): number;
  sends(): number;
  open(
    target: Partial<DriverTarget>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<FakeDriverConnection>;
  load(): Promise<TediousModule>;
}

export function toConnectDriverError(failure: FakeConnectFailure): DriverError {
  if (failure instanceof DriverError) {
    return failure;
  }
  return new DriverError(failure.message ?? "Login failed.", failure);
}

interface FakeColumnRows {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
}

type FakeRowSet = FakeColumnRows | readonly Readonly<Record<string, unknown>>[];

interface FakeBatchSetsReply {
  readonly sets: readonly FakeRowSet[];
}

export type FakeReply = "hang" | Error | FakeRowSet | FakeBatchSetsReply | undefined;

export interface FakePendingRequest {
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
  canceled: boolean;
  finish: (error?: unknown) => void;
}

export type ColumnsCallback = ((columns: readonly string[]) => void) | undefined;
export type RowCallback = ((values: readonly unknown[]) => void) | undefined;

export const canceledError = (): DriverError =>
  new DriverError("Canceled.", { kind: "cancel", code: "ECANCEL" });

export const closedRequestError = (): DriverError =>
  new DriverError("Connection closed before request completed.", {
    kind: "closed",
    code: "ECLOSE",
  });

export const socketLostError = (): DriverError =>
  new DriverError("Connection lost - read ECONNRESET", { kind: "closed", code: "ESOCKET" });

function isColumnRows(reply: unknown): reply is FakeColumnRows {
  return (
    typeof reply === "object" &&
    reply !== null &&
    !Array.isArray(reply) &&
    Array.isArray((reply as { readonly columns?: unknown }).columns) &&
    Array.isArray((reply as { readonly rows?: unknown }).rows)
  );
}

function isBatchSets(reply: unknown): reply is FakeBatchSetsReply {
  return (
    typeof reply === "object" &&
    reply !== null &&
    Array.isArray((reply as { readonly sets?: unknown }).sets)
  );
}

function emitColumnRows(
  reply: FakeColumnRows,
  request: FakePendingRequest,
  onColumns: ColumnsCallback,
  onRow: RowCallback,
): void {
  onColumns?.(reply.columns);
  for (const row of reply.rows) {
    if (request.canceled) {
      return;
    }
    onRow?.(row);
  }
}

function emitObjectRows(
  list: readonly Readonly<Record<string, unknown>>[],
  request: FakePendingRequest,
  onColumns: ColumnsCallback,
  onRow: RowCallback,
): void {
  const names = Object.keys(list[0] ?? {});
  onColumns?.(names);
  for (const row of list) {
    if (request.canceled) {
      return;
    }
    onRow?.(names.map((name) => row[name]));
  }
}

function emitRows(
  reply: FakeRowSet | undefined,
  request: FakePendingRequest,
  onColumns: ColumnsCallback,
  onRow: RowCallback,
): void {
  if (isColumnRows(reply)) {
    emitColumnRows(reply, request, onColumns, onRow);
    return;
  }
  emitObjectRows(Array.isArray(reply) ? reply : [], request, onColumns, onRow);
}

function deliverBatchSets(
  sets: readonly FakeRowSet[],
  request: FakePendingRequest,
  onColumns: ColumnsCallback,
  onRow: RowCallback,
): void {
  for (const set of sets) {
    if (request.canceled) {
      break;
    }
    emitRows(set, request, onColumns, onRow);
  }
}

export function deliverBatchReply(
  reply: FakeReply,
  request: FakePendingRequest,
  onColumns: ColumnsCallback,
  onRow: RowCallback,
): void {
  if (reply === "hang") {
    return;
  }
  if (reply instanceof Error) {
    request.finish(reply);
    return;
  }
  if (Array.isArray(reply)) {
    emitRows(reply, request, onColumns, onRow);
  } else if (isBatchSets(reply)) {
    deliverBatchSets(reply.sets, request, onColumns, onRow);
  }
  request.finish(request.canceled ? canceledError() : undefined);
}

export function deliverStatementReply(
  reply: FakeReply,
  request: FakePendingRequest,
  onColumns: ColumnsCallback,
  onRow: RowCallback,
): void {
  if (reply instanceof Error) {
    request.finish(reply);
    return;
  }
  if (reply === "hang" || isBatchSets(reply)) {
    request.finish(request.canceled ? canceledError() : undefined);
    return;
  }
  emitRows(reply, request, onColumns, onRow);
  request.finish(request.canceled ? canceledError() : undefined);
}
