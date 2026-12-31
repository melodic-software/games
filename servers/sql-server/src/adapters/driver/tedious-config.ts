import { readFileSync } from "node:fs";

import type { EncryptMode } from "../../kernel/config/types.ts";
import { DriverError } from "../../kernel/session/driver-error.ts";
import type { DriverTarget } from "../../kernel/session/pool-types.ts";
import type { TediousErrorLike } from "./tedious-errors.ts";

const ENCRYPT: Readonly<Record<EncryptMode, "strict" | boolean>> = Object.freeze({
  strict: "strict",
  mandatory: true,
  optional: false,
});

export interface TediousConfigOptions {
  readonly readFile?: ((path: string) => Buffer | string) | undefined;
}

export interface TediousConnectionConfig {
  readonly server: string;
  readonly authentication: unknown;
  readonly options: {
    readonly database: string;
    readonly appName: string;
    readonly encrypt: "strict" | boolean;
    readonly trustServerCertificate?: true;
    readonly serverName?: string;
    readonly cryptoCredentialsDetails?: { readonly ca: Buffer | string };
    readonly connectTimeout: number;
    readonly requestTimeout: 0;
    readonly maxRetriesOnTransientErrors: 0;
    readonly enableImplicitTransactions: false;
    readonly abortTransactionOnError: true;
    readonly rowCollectionOnRequestCompletion: false;
    readonly useColumnNames: false;
    readonly port?: number;
    readonly instanceName?: string;
  };
}

interface TediousColumnMeta {
  readonly colName: string;
}

interface TediousRowColumn {
  readonly value: unknown;
}

export interface TediousRequestLike {
  addParameter(name: string, type: unknown, value: unknown): void;
  on(event: "columnMetadata", listener: (columns: readonly TediousColumnMeta[]) => void): this;
  on(event: "row", listener: (row: readonly TediousRowColumn[]) => void): this;
}

export interface TediousConnectionLike {
  connect(callback: (error: TediousErrorLike | null | undefined) => void): void;
  execSql(request: TediousRequestLike): void;
  execSqlBatch(request: TediousRequestLike): void;
  cancel(): boolean;
  reset(callback: (error: TediousErrorLike | null | undefined) => void): void;
  close(): void;
  once(event: "end", listener: () => void): this;
  on(event: "error", listener: () => void): this;
  on(
    event: "errorMessage",
    listener: (message: { readonly number?: unknown } | undefined) => void,
  ): this;
}

export interface TediousModule {
  readonly Connection: new (config: TediousConnectionConfig) => TediousConnectionLike;
  readonly Request: new (
    sql: string,
    callback: (error: TediousErrorLike | null | undefined) => void,
  ) => TediousRequestLike;
  readonly TYPES: { readonly NVarChar: unknown };
}

export function tediousConfig(
  target: DriverTarget,
  { readFile = readFileSync }: TediousConfigOptions = {},
): TediousConnectionConfig {
  const { tls } = target;
  let ca: Buffer | string | undefined;
  if (tls.caFile !== undefined) {
    try {
      ca = readFile(tls.caFile);
    } catch {
      throw new DriverError("connection.caFile cannot be read", { kind: "config" });
    }
  }
  return {
    server: target.server,
    authentication: target.authentication,
    options: {
      database: target.database,
      appName: target.appName,
      encrypt: ENCRYPT[tls.encrypt],
      ...(tls.trustServerCertificate ? { trustServerCertificate: true as const } : {}),
      ...(tls.hostNameInCertificate === undefined ? {} : { serverName: tls.hostNameInCertificate }),
      ...(ca === undefined ? {} : { cryptoCredentialsDetails: { ca } }),
      connectTimeout: Math.max(1, Math.ceil(target.connectTimeoutMs)),
      requestTimeout: 0,
      maxRetriesOnTransientErrors: 0,
      enableImplicitTransactions: false,
      abortTransactionOnError: true,
      rowCollectionOnRequestCompletion: false,
      useColumnNames: false,
      ...(target.port === undefined ? {} : { port: target.port }),
      ...(target.instanceName === undefined ? {} : { instanceName: target.instanceName }),
    },
  };
}

export async function loadTedious(): Promise<TediousModule> {
  try {
    const imported = await import("tedious");
    const module = (imported as unknown as { readonly default?: unknown }).default ?? imported;
    return module as unknown as TediousModule;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new DriverError(
      `cannot load the tedious driver; install @melodic-software/sql-server-mcp with its dependencies: ${message}`,
      { kind: "config" },
    );
  }
}
