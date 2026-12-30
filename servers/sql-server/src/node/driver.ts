import { readFileSync } from "node:fs";

import type { ConnectionConfiguration } from "tedious";

import { toJson } from "../core/outcomes.ts";
import type { TediousAuthentication } from "./config-file.ts";
import {
  classifyConnectError,
  classifyRequestError,
  DriverError,
  selectLoginNumber,
} from "./session-errors.ts";

export { DriverError } from "./session-errors.ts";

export const DEFAULT_SQL_PORT = 1433;
const ADAPTER_DEADLINE_MS = 5_000;
const ENCRYPT_MAP = Object.freeze({ strict: "strict", mandatory: true, optional: false } as const);

export interface BatchRunOptions {
  readonly statement?: boolean | undefined;
  readonly params?: Readonly<Record<string, string | undefined>> | undefined;
  readonly onColumns?: ((columns: string[]) => void) | undefined;
  readonly onRow?: ((values: unknown[]) => void) | undefined;
}

export interface DriverConnection {
  broken(): boolean;
  runBatch(sql: string, options?: BatchRunOptions): Promise<void>;
  cancel(): void;
  reset(): Promise<void>;
  close(): Promise<void>;
}

interface DriverTarget {
  readonly server: string;
  readonly port?: number | undefined;
  readonly instanceName?: string | undefined;
  readonly database: string;
  readonly appName: string;
  readonly connectTimeoutMs: number;
  readonly authentication: TediousAuthentication;
  readonly tls: {
    readonly encrypt: "strict" | "mandatory" | "optional";
    readonly trustServerCertificate: boolean;
    readonly hostNameInCertificate?: string | undefined;
    readonly caFile?: string | undefined;
  };
}

export interface SqlDriver {
  open(
    target: DriverTarget,
    options?: { readonly signal?: AbortSignal | undefined },
  ): Promise<DriverConnection>;
}

export function tediousConfig(
  target: DriverTarget,
  options: { readonly readFile?: (path: string) => Buffer } = {},
): ConnectionConfiguration {
  const readFile = options.readFile ?? readFileSync;
  let ca: Buffer | undefined;
  if (target.tls.caFile !== undefined) {
    try {
      ca = readFile(target.tls.caFile);
    } catch {
      throw new DriverError("connection.caFile cannot be read", { kind: "config" });
    }
  }
  const port = target.instanceName === undefined ? (target.port ?? DEFAULT_SQL_PORT) : undefined;
  return {
    server: target.server,
    authentication: target.authentication as NonNullable<ConnectionConfiguration["authentication"]>,
    options: {
      database: target.database,
      appName: target.appName,
      encrypt: ENCRYPT_MAP[target.tls.encrypt],
      ...(target.tls.trustServerCertificate ? { trustServerCertificate: true } : {}),
      ...(target.tls.hostNameInCertificate === undefined
        ? {}
        : { serverName: target.tls.hostNameInCertificate }),
      ...(ca === undefined ? {} : { cryptoCredentialsDetails: { ca } }),
      connectTimeout: Math.max(1, Math.ceil(target.connectTimeoutMs)),
      requestTimeout: 0,
      maxRetriesOnTransientErrors: 0,
      enableImplicitTransactions: false,
      abortTransactionOnError: true,
      rowCollectionOnRequestCompletion: false,
      useColumnNames: false,
      ...(port === undefined ? {} : { port }),
      ...(target.instanceName === undefined ? {} : { instanceName: target.instanceName }),
    },
  };
}

function withDeadline<T>(promise: Promise<T>, onExpire: () => T | Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        Promise.resolve().then(onExpire).then(resolve, reject);
      }, ADAPTER_DEADLINE_MS);
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

type TediousModule = typeof import("tedious");
const extractList = <T>(input: T[] | Record<string, T>): T[] =>
  Array.isArray(input) ? input : Object.values(input);

function wrapConnection(
  tedious: TediousModule,
  connection: import("tedious").Connection,
): DriverConnection {
  let broken = false;
  const ended = new Promise<void>((resolve) => {
    connection.once("end", () => {
      broken = true;
      resolve();
    });
  });
  connection.on("error", () => {
    broken = true;
  });

  return {
    broken: () => broken,
    runBatch(sql, opts = {}) {
      return new Promise<void>((resolve, reject) => {
        const request = new tedious.Request(sql, (error) =>
          error ? reject(classifyRequestError(error)) : resolve(),
        );
        for (const [name, value] of Object.entries(opts.params ?? {})) {
          request.addParameter(name, tedious.TYPES.NVarChar, value ?? null);
        }
        if (opts.onColumns !== undefined) {
          const onColumns = opts.onColumns;
          request.on("columnMetadata", (cols) =>
            onColumns(extractList(cols).map((c) => c.colName)),
          );
        }
        if (opts.onRow !== undefined) {
          const onRow = opts.onRow;
          request.on(
            "row",
            (
              row: Array<{ readonly value: unknown }> | Record<string, { readonly value: unknown }>,
            ) => onRow(extractList(row).map((c) => toJson(c.value))),
          );
        }
        if (opts.statement) {
          connection.execSql(request);
        } else {
          connection.execSqlBatch(request);
        }
      });
    },
    cancel() {
      try {
        connection.cancel();
      } catch {
        broken = true;
      }
    },
    reset() {
      return withDeadline(
        new Promise<void>((resolve, reject) =>
          connection.reset((error) => (error ? reject(classifyRequestError(error)) : resolve())),
        ),
        () => Promise.reject(new DriverError("session reset timed out", { kind: "closed" })),
      );
    },
    close() {
      broken = true;
      try {
        connection.close();
      } catch {
        return Promise.resolve();
      }
      return withDeadline(ended, () => undefined);
    },
  };
}

function createTediousDriver(
  options: { readonly readFile?: (path: string) => Buffer } = {},
): SqlDriver {
  let cached: Promise<TediousModule> | undefined;
  const load = (): Promise<TediousModule> => {
    cached ??= import("tedious").catch((error: unknown) => {
      cached = undefined;
      const detail = error instanceof Error ? error.message : String(error);
      throw new DriverError(`cannot load tedious driver: ${detail}`, { kind: "config" });
    });
    return cached;
  };

  return Object.freeze({
    async open(target: DriverTarget, opts: { readonly signal?: AbortSignal | undefined } = {}) {
      const tedious = await load();
      const connection = new tedious.Connection(tediousConfig(target, options));
      const wrapped = wrapConnection(tedious, connection);
      let loginNumber: number | undefined;
      connection.on("errorMessage", (msg) => {
        loginNumber = selectLoginNumber(loginNumber, msg?.number);
      });
      return new Promise<DriverConnection>((resolve, reject) => {
        let settled = false;
        const onAbort = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          void wrapped.close();
          reject(new DriverError("connection attempt was abandoned", { kind: "aborted" }));
        };
        if (opts.signal?.aborted) {
          onAbort();
          return;
        }
        opts.signal?.addEventListener("abort", onAbort, { once: true });
        connection.connect((error) => {
          opts.signal?.removeEventListener("abort", onAbort);
          if (settled) {
            return;
          }
          settled = true;
          if (error) {
            void wrapped.close();
            reject(classifyConnectError(error, loginNumber));
          } else {
            resolve(wrapped);
          }
        });
      });
    },
  });
}

export const tediousDriver: SqlDriver = createTediousDriver();
