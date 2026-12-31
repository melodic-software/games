import { toJson } from "../../kernel/policy/values.ts";
import { DriverError } from "../../kernel/session/driver-error.ts";
import type {
  DriverConnection,
  DriverPort,
  DriverTarget,
  RunBatchOptions,
} from "../../kernel/session/pool-types.ts";
import {
  loadTedious,
  type TediousConnectionLike,
  type TediousModule,
  tediousConfig,
} from "./tedious-config.ts";
import {
  classifyConnectError,
  classifyRequestError,
  selectLoginErrorNumber,
} from "./tedious-errors.ts";

export { classifyConnectError, classifyRequestError, selectLoginErrorNumber, tediousConfig };

const ADAPTER_DEADLINE_MS = 5_000;

export interface TediousDriverOptions {
  readonly load?: () => Promise<TediousModule> | TediousModule;
  readonly readFile?: ((path: string) => Buffer | string) | undefined;
}

interface TrackedState {
  broken: boolean;
  ended: Promise<void>;
}

function deadline<T>(
  promise: Promise<T>,
  ms: number,
  onExpire: (
    resolve: (value: T | PromiseLike<T>) => void,
    reject: (reason?: unknown) => void,
  ) => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => onExpire(resolve, reject), ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

function track(connection: TediousConnectionLike): TrackedState {
  const state: TrackedState = { broken: false, ended: Promise.resolve() };
  state.ended = new Promise<void>((resolve) =>
    connection.once("end", () => {
      state.broken = true;
      resolve();
    }),
  );
  connection.on("error", () => {
    state.broken = true;
  });
  return state;
}

function wrap(
  module: TediousModule,
  connection: TediousConnectionLike,
  state: TrackedState,
): DriverConnection {
  const { ended } = state;
  return {
    broken: (): boolean => state.broken,

    runBatch(
      sql: string,
      { statement = false, params = {}, onColumns, onRow }: RunBatchOptions = {},
    ): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        const request = new module.Request(sql, (error) =>
          error ? reject(classifyRequestError(error)) : resolve(),
        );
        for (const [name, value] of Object.entries(params)) {
          request.addParameter(name, module.TYPES.NVarChar, value ?? null);
        }
        if (onColumns) {
          request.on("columnMetadata", (columns) =>
            onColumns(columns.map((column) => column.colName)),
          );
        }
        if (onRow) {
          request.on("row", (row) => onRow(row.map((column) => toJson(column.value))));
        }
        if (statement) {
          connection.execSql(request);
        } else {
          connection.execSqlBatch(request);
        }
      });
    },

    cancel(): void {
      try {
        connection.cancel();
      } catch {
        state.broken = true;
      }
    },

    reset(): Promise<void> {
      return deadline<void>(
        new Promise<void>((resolve, reject) =>
          connection.reset((error) => (error ? reject(classifyRequestError(error)) : resolve())),
        ),
        ADAPTER_DEADLINE_MS,
        (_resolve, reject) =>
          reject(new DriverError("the session reset did not finish", { kind: "closed" })),
      );
    },

    close(): Promise<void> {
      state.broken = true;
      try {
        connection.close();
      } catch {
        return Promise.resolve();
      }
      return deadline<void>(ended, ADAPTER_DEADLINE_MS, (resolve) => resolve());
    },
  };
}

export function createTediousDriver({
  load = loadTedious,
  readFile,
}: TediousDriverOptions = {}): Readonly<DriverPort> {
  let loaded: Promise<TediousModule> | undefined;
  const module = (): Promise<TediousModule> => {
    loaded ??= Promise.resolve()
      .then(load)
      .catch((error: unknown) => {
        loaded = undefined;
        throw error;
      });
    return loaded;
  };

  return Object.freeze({
    async open(
      target: DriverTarget,
      { signal }: { readonly signal?: AbortSignal } = {},
    ): Promise<DriverConnection> {
      const tedious = await module();
      const config = tediousConfig(target, { readFile });
      let connection: TediousConnectionLike;
      try {
        connection = new tedious.Connection(config);
      } catch {
        throw new DriverError("the driver refused the connection settings", { kind: "config" });
      }
      const state = track(connection);
      let loginNumber: number | undefined;
      connection.on("errorMessage", (message) => {
        loginNumber = selectLoginErrorNumber(loginNumber, message?.number);
      });
      return new Promise<DriverConnection>((resolve, reject) => {
        let settled = false;
        const onAbort = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          reject(
            new DriverError("the connection attempt was abandoned", {
              kind: "aborted",
              closed: Promise.resolve(wrap(tedious, connection, state).close()),
            }),
          );
        };
        if (signal?.aborted) {
          onAbort();
          return;
        }
        signal?.addEventListener("abort", onAbort, { once: true });
        connection.connect((error) => {
          signal?.removeEventListener("abort", onAbort);
          if (settled) {
            return;
          }
          settled = true;
          if (error) {
            const classified = classifyConnectError(error, loginNumber);
            classified.closed = Promise.resolve(wrap(tedious, connection, state).close());
            reject(classified);
          } else {
            resolve(wrap(tedious, connection, state));
          }
        });
      });
    },
  });
}

export const tediousDriver: Readonly<DriverPort> = createTediousDriver();
