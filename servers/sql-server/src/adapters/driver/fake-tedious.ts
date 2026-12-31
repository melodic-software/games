import { EventEmitter } from "node:events";

import type { DriverConnection, DriverTarget } from "../../kernel/session/pool-types.ts";
import type {
  TediousConnectionConfig,
  TediousConnectionLike,
  TediousModule,
  TediousRequestLike,
} from "./tedious-config.ts";
import type { TediousErrorLike } from "./tedious-errors.ts";

export type OpenCoreFn = (
  target: Partial<DriverTarget>,
  options?: { readonly signal?: AbortSignal },
) => Promise<DriverConnection>;

function toTediousError(error: unknown, fallbackKind?: boolean): TediousErrorLike {
  const err = error instanceof Error ? error : new Error(String(error));
  const record = error as {
    readonly kind?: unknown;
    readonly code?: unknown;
    readonly number?: unknown;
  };
  const extras = fallbackKind
    ? { code: record.kind === "login" ? "ELOGIN" : "ESOCKET" }
    : {
        code: typeof record.code === "string" ? record.code : undefined,
        number: typeof record.number === "number" ? record.number : undefined,
      };
  return Object.assign(new Error(err.message), extras);
}

export function tediousShaped(openCore: OpenCoreFn): TediousModule {
  class FakeRequest extends EventEmitter implements TediousRequestLike {
    readonly sql: string;
    readonly callback: (error: TediousErrorLike | null | undefined) => void;
    readonly parameters: Record<string, unknown> = {};

    constructor(sql: string, callback: (error: TediousErrorLike | null | undefined) => void) {
      super();
      this.sql = sql;
      this.callback = callback;
    }

    addParameter(name: string, _type: unknown, value: unknown): void {
      this.parameters[name] = value;
    }
  }

  class FakeConnection extends EventEmitter implements TediousConnectionLike {
    readonly config: TediousConnectionConfig;
    private core: DriverConnection | undefined;

    constructor(config: TediousConnectionConfig) {
      super();
      this.config = config;
    }

    connect(callback: (error: TediousErrorLike | null | undefined) => void): void {
      const { options } = this.config;
      openCore({
        server: this.config.server,
        ...(options.port === undefined ? {} : { port: options.port }),
        ...(options.instanceName === undefined ? {} : { instanceName: options.instanceName }),
        database: options.database,
      }).then(
        (core) => {
          this.core = core;
          callback(null);
        },
        (error: unknown) => callback(toTediousError(error, true)),
      );
    }

    private run(request: TediousRequestLike, statement: boolean): void {
      const fakeRequest = request as FakeRequest;
      this.core
        ?.runBatch(fakeRequest.sql, {
          statement,
          params: fakeRequest.parameters,
          onColumns: (names) =>
            fakeRequest.emit(
              "columnMetadata",
              names.map((colName) => ({ colName })),
            ),
          onRow: (values) =>
            fakeRequest.emit(
              "row",
              values.map((value) => ({ value })),
            ),
        })
        .then(
          () => fakeRequest.callback(null),
          (error: unknown) => fakeRequest.callback(toTediousError(error, false)),
        );
    }

    execSqlBatch(request: TediousRequestLike): void {
      this.run(request, false);
    }

    execSql(request: TediousRequestLike): void {
      this.run(request, true);
    }

    cancel(): boolean {
      this.core?.cancel();
      return true;
    }

    reset(callback: (error: TediousErrorLike | null | undefined) => void): void {
      void this.core?.reset().then(() => callback(null));
    }

    close(): void {
      if (!this.core) {
        this.emit("end");
        return;
      }
      void Promise.resolve(this.core.close()).then(() => this.emit("end"));
    }
  }

  return {
    Connection: FakeConnection,
    Request: FakeRequest,
    TYPES: { NVarChar: "NVarChar" },
  };
}
