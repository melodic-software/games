export const REFUSALS = Object.freeze({
  "config-invalid":
    "fix the config file the message names and restart the server; no environment is served until the config is valid",
  "environment-required":
    "name one of the allowed environments in the environment argument; describe_environments lists them",
  "environment-not-allowed":
    "use an environment from the allow-list; reaching another takes a registration a person makes",
  "environment-closed":
    "a config reload left no previous database or environment in force; restart the server to apply the new config",
  "project-not-allowed":
    "start the session from a project directory inside one of the environment's allowedProjectRoots; changing that list is a config change a person makes",
  "database-required":
    "name the database in the database argument; describe_environments lists what the environment allows",
  "database-not-allowed":
    "use a database the environment allows; describe_environments lists its names and patterns",
  "write-not-opted-in":
    "run the write from a registration started with --write on an environment whose write block names a write login",
  "expected-rows-above-max":
    "split the write so each call expects no more rows than the environment's write.maxRows",
  "preview-token-required":
    "run preview_write with the same environment, database, sql and expectedRows, and pass the previewToken it returns; the environment's write.confirmAbove asks for one above it",
  "preview-token-mismatch":
    "a preview token is good once, for the environment, database, sql and expectedRows it was issued for; run preview_write again for this write",
  "preview-token-expired": "the preview token is past its lifetime; run preview_write again",
  "client-not-accepted":
    "the environment's acceptedClients does not list this client's name; use a listed client, or change acceptedClients",
  "audit-unavailable":
    "set audit.dir to an existing directory outside the project that this user can write, or fix the cause the message names; nothing was sent",
  "statement-refused": "rewrite the statement so the write framing guard accepts it",
  "statement-too-long":
    "shorten the statement to the environment's limits.maxStatementChars or less; describe_environments gives the cap in force",
  "invalid-arguments": "match the tool's input schema",
  "policy-error": "the policy check failed, so the call was refused; report the message",
} as const);

const OUTCOMES = Object.freeze({
  "auth-failed":
    "check that the login the config names exists, is enabled and that its secret reference yields its current password; for entra-default, sign in again with the credential source it uses",
  busy: "every connection the environment allows was in use for the whole time budget; retry, or raise connection.poolMax or limits.wallClockMs",
  committed: "nothing to do: the write committed",
  "database-unavailable":
    "the database does not exist, is unavailable, or cannot be opened by this login; check list_databases, or wait and retry if the database is temporarily unavailable",
  "failed-before-send": "nothing reached the database; fix the cause the message names and retry",
  "identity-drift":
    "the connection runs as a login other than the one it signed in with, so it was discarded and nothing was sent; retry, and if it repeats, report the message and the server log",
  internal:
    "the server hit an unexpected error; retry once, then report the message and the server log",
  "lock-timeout": "another session held a lock past limits.lockTimeoutMs; retry later or read less",
  refused:
    "the call was refused before its statement ran and changed nothing; read the message for the rule",
  "refused-identity":
    "the server is not the one the environment's expect block names; check the config's server and expect",
  "result-too-wide": "select fewer or shorter-named columns, or raise limits.maxResultChars",
  "rolled-back": "the write rolled back and changed nothing; read the message, then retry",
  "rolled-back-count-mismatch":
    "the write affected a different row count than expected and rolled back; check the WHERE clause",
  "server-error":
    "the server answered with an error; read the message, fix the statement or the name it gives, and retry",
  timeout:
    "the call ran past its time budget in the phase it names; retry, or raise the limit for that phase",
  tls: "the TLS handshake failed; check connection.encrypt, connection.caFile, connection.hostNameInCertificate and the server certificate",
  unknown: "whether the write committed is not known; read the table before trying again",
  unreachable:
    "the server could not be reached; check that it is up and the server and port in the config",
} as const);

export type RefusalCode = keyof typeof REFUSALS;
export type OutcomeCode = keyof typeof OUTCOMES;
export type FailurePhase = "queue" | "secret" | "connect" | "execute";

export const CATALOG: Readonly<Record<RefusalCode | OutcomeCode, string>> = Object.freeze({
  ...OUTCOMES,
  ...REFUSALS,
});

export interface RefusalPayload {
  readonly code: RefusalCode | OutcomeCode;
  readonly environment?: string;
  readonly phase?: FailurePhase;
  readonly auditFailed?: boolean;
  readonly next: string;
}

export class ToolInputError extends Error {
  readonly code: RefusalCode;
  readonly environment: string | undefined;
  auditFailed: boolean;

  constructor(
    message: string,
    options: {
      readonly code?: RefusalCode;
      readonly environment?: string;
      readonly cause?: unknown;
    } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ToolInputError";
    this.code = options.code ?? "invalid-arguments";
    this.environment = options.environment;
    this.auditFailed = false;
  }

  get refusal(): RefusalPayload {
    return {
      code: this.code,
      ...(this.environment === undefined ? {} : { environment: this.environment }),
      ...(this.auditFailed ? { auditFailed: true } : {}),
      next: REFUSALS[this.code],
    };
  }
}

export interface OutcomeErrorOptions {
  readonly code: OutcomeCode;
  readonly phase?: FailurePhase | undefined;
  readonly environment?: string | undefined;
  readonly sent?: boolean | undefined;
  readonly timedOut?: boolean | undefined;
  readonly cause?: unknown;
  readonly auditFailed?: boolean | undefined;
  readonly number?: number | undefined;
}

export class OutcomeError extends Error {
  readonly code: OutcomeCode;
  readonly outcome: OutcomeCode;
  readonly phase: FailurePhase | undefined;
  readonly environment: string | undefined;
  readonly sent: boolean;
  readonly timedOut: boolean;
  readonly number: number | undefined;
  auditFailed: boolean;
  statementIndex: number | undefined;

  constructor(message: string, options: OutcomeErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "OutcomeError";
    this.code = options.code;
    this.outcome = options.code;
    this.phase = options.phase;
    this.environment = options.environment;
    this.sent = options.sent ?? false;
    this.timedOut = options.timedOut ?? false;
    this.number = options.number;
    this.auditFailed = options.auditFailed ?? false;
  }

  get refusal(): RefusalPayload {
    return {
      code: this.code,
      ...(this.environment === undefined ? {} : { environment: this.environment }),
      ...(this.phase === undefined ? {} : { phase: this.phase }),
      ...(this.auditFailed ? { auditFailed: true } : {}),
      next: OUTCOMES[this.code],
    };
  }
}

export const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function toJson(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    let hex = "0x";
    for (const byte of value) {
      hex += byte.toString(16).padStart(2, "0");
    }
    return hex;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value;
}
