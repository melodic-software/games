import {
  EXPECT_MISMATCH_NUMBER,
  IDENTITY_DRIFT_NUMBER,
  LOCK_TIMEOUT_NUMBER,
} from "../core/framing.ts";
import { OutcomeError } from "../core/outcomes.ts";

const LOGIN_FAILED = 18456;
const TLS_CODE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|ERR_TLS|ERR_SSL|EPROTO/;
const UNREACHABLE_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EADDRNOTAVAIL",
  "ECONNRESET",
  "EPIPE",
]);
const LOST_CODES = new Set([
  "ECLOSE",
  "EINVALIDSTATE",
  "ESOCKET",
  "ETIMEDOUT",
  "ECONNABORTED",
  "ENETDOWN",
  "EHOSTDOWN",
  ...UNREACHABLE_CODES,
]);

export type DriverErrorKind =
  | "tls"
  | "login"
  | "timeout"
  | "unreachable"
  | "cancel"
  | "closed"
  | "server"
  | "config"
  | "aborted";

export class DriverError extends Error {
  readonly kind: DriverErrorKind;
  readonly number: number | undefined;
  readonly code: string | undefined;

  constructor(
    message: string,
    options: {
      readonly kind: DriverErrorKind;
      readonly number?: number | undefined;
      readonly code?: string | undefined;
    },
  ) {
    super(message);
    this.name = "DriverError";
    this.kind = options.kind;
    this.number = options.number;
    this.code = options.code;
  }
}

interface RawDriverError {
  readonly message?: unknown;
  readonly code?: unknown;
  readonly number?: unknown;
  readonly syscall?: unknown;
  readonly cause?: unknown;
}

export function selectLoginNumber(
  current: number | undefined,
  incoming: unknown,
): number | undefined {
  if (typeof incoming !== "number") {
    return current;
  }
  if (current === undefined || (current === LOGIN_FAILED && incoming !== LOGIN_FAILED)) {
    return incoming;
  }
  return current;
}

function extractCauseCodes(error: RawDriverError): string[] {
  const cause = error.cause as
    | { readonly code?: unknown; readonly errors?: readonly RawDriverError[] }
    | undefined;
  if (cause === undefined || cause === null) {
    return [];
  }
  if (Array.isArray(cause.errors)) {
    return cause.errors
      .map((inner) => (typeof inner.code === "string" ? inner.code : ""))
      .filter((code) => code !== "");
  }
  return typeof cause.code === "string" ? [cause.code] : [];
}

export function classifyConnectError(raw: unknown, loginNumber?: number): DriverError {
  const err = (raw ?? {}) as RawDriverError;
  const code = typeof err.code === "string" ? err.code : undefined;
  const message = typeof err.message === "string" ? err.message : "the connection failed";
  const causes = extractCauseCodes(err);
  if (code === "EENCRYPT" || causes.some((item) => TLS_CODE.test(item))) {
    return new DriverError(message, { kind: "tls", code });
  }
  if (code === "ELOGIN") {
    return new DriverError(message, {
      kind: "login",
      number: selectLoginNumber(loginNumber, err.number),
      code,
    });
  }
  if (code === "ETIMEOUT") {
    return new DriverError(message, { kind: "timeout", code });
  }
  return new DriverError(message, {
    kind: "unreachable",
    code,
    number: loginNumber,
  });
}

export function classifyRequestError(raw: unknown): DriverError {
  const err = (raw ?? {}) as RawDriverError;
  const code = typeof err.code === "string" ? err.code : undefined;
  const message = typeof err.message === "string" ? err.message : "the request failed";
  if (code === "ECANCEL" || code === "ABORT_ERR") {
    return new DriverError(message, { kind: "cancel", code: "ECANCEL" });
  }
  if (code === "ETIMEOUT") {
    return new DriverError(message, { kind: "timeout", code });
  }
  if (
    code !== undefined &&
    (LOST_CODES.has(code) || TLS_CODE.test(code) || typeof err.syscall === "string")
  ) {
    return new DriverError(message, { kind: "closed", code });
  }
  return new DriverError(message, {
    kind: "server",
    number: typeof err.number === "number" ? err.number : undefined,
    code,
  });
}

function classifyServerDriverError(
  error: DriverError,
  environment: string,
  phase: "connect" | "execute",
  sent: boolean,
): OutcomeError {
  if (error.number === IDENTITY_DRIFT_NUMBER) {
    return new OutcomeError(`${environment}: connection identity drift detected`, {
      code: "identity-drift",
      phase,
      environment,
      sent: false,
      cause: error,
    });
  }
  if (error.number === EXPECT_MISMATCH_NUMBER) {
    return new OutcomeError(`${environment}: server identity did not match expect`, {
      code: "refused-identity",
      phase,
      environment,
      sent: false,
      cause: error,
    });
  }
  const code = error.number === LOCK_TIMEOUT_NUMBER ? "lock-timeout" : "server-error";
  return new OutcomeError(`${environment}: ${error.message}`, {
    code,
    phase,
    environment,
    sent,
    number: error.number,
    cause: error,
  });
}

function classifyDriverKind(
  error: DriverError,
  environment: string,
  phase: "connect" | "execute",
  sent: boolean,
): OutcomeError | undefined {
  if (error.kind === "tls") {
    return new OutcomeError(`${environment}: ${error.message}`, {
      code: "tls",
      phase,
      environment,
      sent,
      cause: error,
    });
  }
  if (error.kind === "login" || (error.kind === "server" && error.number === LOGIN_FAILED)) {
    return new OutcomeError(`${environment}: ${error.message}`, {
      code: "auth-failed",
      phase,
      environment,
      sent,
      cause: error,
    });
  }
  if (error.kind === "timeout") {
    return new OutcomeError(`${environment}: ${error.message}`, {
      code: "timeout",
      phase,
      environment,
      sent,
      timedOut: sent,
      cause: error,
    });
  }
  if (error.kind === "unreachable" || error.kind === "closed") {
    return new OutcomeError(`${environment}: ${error.message}`, {
      code: "unreachable",
      phase,
      environment,
      sent,
      cause: error,
    });
  }
  return error.kind === "server"
    ? classifyServerDriverError(error, environment, phase, sent)
    : undefined;
}

export function classifySessionError(
  error: unknown,
  context: {
    readonly environment: string;
    readonly phase: "connect" | "execute";
    readonly sent: boolean;
    readonly timedOut: boolean;
    readonly timerMs: number;
  },
): OutcomeError {
  if (error instanceof OutcomeError) {
    return error;
  }
  const { environment, phase, sent, timedOut, timerMs } = context;
  if (timedOut) {
    return new OutcomeError(`call timed out after ${timerMs} ms in ${phase}`, {
      code: "timeout",
      phase,
      environment,
      sent,
      timedOut: true,
      cause: error,
    });
  }
  if (error instanceof DriverError) {
    const mapped = classifyDriverKind(error, environment, phase, sent);
    if (mapped !== undefined) {
      return mapped;
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  return new OutcomeError(`${environment}: ${message}`, {
    code: "internal",
    phase,
    environment,
    sent,
    cause: error,
  });
}
