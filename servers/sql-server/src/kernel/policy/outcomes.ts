import { REFUSALS } from "./refusals.ts";

export const OUTCOMES = Object.freeze({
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
  "rolled-back-signature-mismatch":
    "the script changed something its approval did not cover and rolled back; preview it again",
  "server-error":
    "the server answered with an error; read the message, fix the statement or the name it gives, and retry",
  timeout:
    "the call ran past its time budget in the phase it names; retry, or raise the limit for that phase",
  tls: "the TLS handshake failed; check connection.encrypt, connection.caFile, connection.hostNameInCertificate and the server certificate",
  unknown: "whether the write committed is not known; read the table before trying again",
  unreachable:
    "the server could not be reached; check that it is up and the server and port in the config, or wait for the breaker to retry",
} as const);

export type OutcomeCode = keyof typeof OUTCOMES;

export const CATALOG: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries({ ...OUTCOMES, ...REFUSALS }).sort(([a], [b]) => a.localeCompare(b)),
  ),
);

export const PENDING = Object.freeze({ "rolled-back": "write rollback check" } as const);

const PHASES = Object.freeze(["queue", "secret", "connect", "execute", "breaker"] as const);

export type OutcomePhase = (typeof PHASES)[number];

export interface OutcomeErrorOptions {
  readonly code: OutcomeCode;
  readonly phase?: OutcomePhase | undefined;
  readonly environment?: string | undefined;
  readonly sent?: boolean | undefined;
  readonly timedOut?: boolean | undefined;
  readonly cause?: unknown;
  readonly auditFailed?: boolean | undefined;
}

export interface OutcomeRefusal {
  readonly code: OutcomeCode;
  readonly environment?: string;
  readonly phase?: OutcomePhase;
  readonly auditFailed?: true;
  readonly next: string;
}

export class OutcomeError extends Error {
  readonly code: OutcomeCode;
  readonly outcome: OutcomeCode;
  readonly phase: OutcomePhase | undefined;
  environment: string | undefined;
  readonly sent: boolean;
  declare readonly timedOut?: true;
  declare readonly auditFailed?: true;
  declare statement?: number;

  constructor(
    message: string,
    { code, phase, environment, sent = false, timedOut, cause, auditFailed }: OutcomeErrorOptions,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    if (!Object.hasOwn(OUTCOMES, code)) {
      throw new TypeError(`unknown outcome code ${String(code)}`);
    }
    if (phase !== undefined && !PHASES.includes(phase)) {
      throw new TypeError(`unknown phase ${String(phase)}`);
    }
    this.name = "OutcomeError";
    this.code = code;
    this.outcome = code;
    this.phase = phase;
    this.environment = environment;
    this.sent = sent;
    if (timedOut) {
      this.timedOut = true;
    }
    if (auditFailed) {
      this.auditFailed = true;
    }
  }

  get refusal(): OutcomeRefusal {
    return {
      code: this.code,
      ...(this.environment === undefined ? {} : { environment: this.environment }),
      ...(this.phase === undefined ? {} : { phase: this.phase }),
      ...(this.auditFailed ? { auditFailed: true as const } : {}),
      next: OUTCOMES[this.code],
    };
  }
}
