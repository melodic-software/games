import { DriverError } from "../../kernel/session/driver-error.ts";
import type { DriverTarget, RunBatchOptions } from "../../kernel/session/pool-types.ts";
import {
  canceledError,
  closedRequestError,
  deliverBatchReply,
  deliverStatementReply,
  type FakeDriver,
  type FakeDriverConnection,
  type FakeDriverOptions,
  type FakeDriverState,
  type FakePendingRequest,
  socketLostError,
  toConnectDriverError,
} from "./fake-reply.ts";
import { tediousShaped } from "./fake-tedious.ts";
import type { TediousModule } from "./tedious-config.ts";

const later = (fn: () => void): NodeJS.Immediate => setImmediate(fn);

export function createFakeDriver({
  rows = [],
  hang = false,
  connectHang = false,
  connectError,
  answer,
  lossAfterSend,
  trancount = 0,
  closeThrows,
}: FakeDriverOptions = {}): FakeDriver {
  const log: Record<string, unknown>[] = [];
  let connects = 0;
  let attempts = 0;
  let sends = 0;
  let sequence = 0;
  const state: FakeDriverState = { trancount, open: 0, maxOpen: 0, connections: [] };

  function openCore(
    target: Partial<DriverTarget>,
    { signal }: { readonly signal?: AbortSignal } = {},
  ): Promise<FakeDriverConnection> {
    attempts += 1;
    const id = ++sequence;
    log.push({ event: "open", id, target });
    const failure =
      typeof connectError === "function" ? connectError(attempts, target) : connectError;
    const hangs = typeof connectHang === "function" ? connectHang(attempts, target) : connectHang;
    let ended = false;
    let endedResolve!: () => void;
    const endedPromise = new Promise<void>((resolve) => {
      endedResolve = resolve;
    });
    const end = (): void => {
      if (ended) {
        return;
      }
      ended = true;
      state.open -= 1;
      log.push({ event: "closed", id });
      endedResolve();
    };
    state.open += 1;
    state.maxOpen = Math.max(state.maxOpen, state.open);
    const close = (): Promise<void> => {
      log.push({ event: "close", id });
      if (closeThrows) {
        later(end);
        throw closeThrows;
      }
      later(end);
      return endedPromise;
    };
    let current: FakePendingRequest | null = null;
    let broken = false;

    const runPlainBatch = (
      sql: string,
      request: FakePendingRequest,
      { onColumns, onRow }: Pick<RunBatchOptions, "onColumns" | "onRow">,
    ): void => {
      later(() => {
        if (/@@TRANCOUNT AS trancount/.test(sql)) {
          onColumns?.(["trancount"]);
          onRow?.([state.trancount]);
        }
        const reply = answer?.(sql, { batch: true, connection });
        deliverBatchReply(reply, request, onColumns, onRow);
      });
    };

    const runStatement = (
      sql: string,
      request: FakePendingRequest,
      { params, onColumns, onRow }: Pick<RunBatchOptions, "params" | "onColumns" | "onRow">,
    ): void => {
      sends += 1;
      if (lossAfterSend?.(sql)) {
        later(() => {
          broken = true;
          end();
          request.finish(socketLostError());
        });
        return;
      }
      const reply = answer ? answer(sql, { batch: false, connection, params }) : rows;
      if (reply === "hang" || (hang && answer === undefined)) {
        return;
      }
      later(() => deliverStatementReply(reply, request, onColumns, onRow));
    };

    const connection: FakeDriverConnection = {
      id,
      target,
      broken: (): boolean => broken || ended,
      runBatch(
        sql: string,
        { statement = false, params = {}, onColumns, onRow }: RunBatchOptions = {},
      ): Promise<void> {
        log.push({ event: "request", id, batch: !statement, sql, parameters: params });
        if (ended) {
          return Promise.reject(closedRequestError());
        }
        return new Promise<void>((resolve, reject) => {
          const request: FakePendingRequest = {
            resolve,
            reject,
            canceled: false,
            finish: (error?: unknown) => {
              if (current !== request) {
                return;
              }
              current = null;
              if (error) {
                reject(error);
              } else {
                resolve();
              }
            },
          };
          current = request;
          if (statement) {
            runStatement(sql, request, { params, onColumns, onRow });
          } else {
            runPlainBatch(sql, request, { onColumns, onRow });
          }
        });
      },
      cancel(): void {
        log.push({ event: "cancel", id });
        const request = current;
        if (!request) {
          return;
        }
        request.canceled = true;
        later(() => request.finish(canceledError()));
      },
      reset(): Promise<void> {
        log.push({ event: "reset", id });
        return new Promise<void>((resolve) => later(resolve));
      },
      close,
      emitError(): void {
        broken = true;
      },
    };

    return new Promise<FakeDriverConnection>((resolve, reject) => {
      const onAbort = (): void => {
        reject(
          new DriverError("the connection attempt was abandoned", {
            kind: "aborted",
            closed: close(),
          }),
        );
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      if (hangs) {
        return;
      }
      later(() => {
        signal?.removeEventListener("abort", onAbort);
        if (signal?.aborted) {
          return;
        }
        if (failure) {
          const error = toConnectDriverError(failure);
          error.closed = close();
          reject(error);
          return;
        }
        connects += 1;
        state.connections.push(connection);
        resolve(connection);
      });
    });
  }

  return {
    log,
    state,
    connects: (): number => connects,
    attempts: (): number => attempts,
    sends: (): number => sends,
    open: openCore,
    load: async (): Promise<TediousModule> => tediousShaped(openCore),
  };
}
