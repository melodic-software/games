import { DriverError } from "../../kernel/session/driver-error.ts";
import { LOGIN_FAILED } from "../../kernel/session/pool-registry.ts";

export interface TediousErrorLike {
  readonly message?: string | undefined;
  readonly code?: string | undefined;
  readonly number?: number | undefined;
  readonly syscall?: string | undefined;
  readonly cause?: unknown;
}

const TLS_CODE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|ERR_TLS|ERR_SSL|EPROTO/;
const UNREACHABLE_CODE = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EADDRNOTAVAIL",
  "ECONNRESET",
  "EPIPE",
]);

const LOST_CODE = new Set([
  "ECLOSE",
  "EINVALIDSTATE",
  "ESOCKET",
  "ETIMEDOUT",
  "ECONNABORTED",
  "ENETDOWN",
  "EHOSTDOWN",
  ...UNREACHABLE_CODE,
]);

export function selectLoginErrorNumber(
  current: number | undefined,
  incoming: unknown,
): number | undefined {
  if (typeof incoming !== "number") {
    return current;
  }
  if (current === undefined) {
    return incoming;
  }
  if (current === LOGIN_FAILED && incoming !== LOGIN_FAILED) {
    return incoming;
  }
  return current;
}

const causeCodes = (error: TediousErrorLike | undefined): string[] => {
  const cause = error?.cause;
  if (typeof cause !== "object" || cause === null) {
    return [];
  }
  const record = cause as {
    readonly code?: unknown;
    readonly errors?: readonly ({ readonly code?: unknown } | undefined)[];
  };
  if (Array.isArray(record.errors)) {
    return record.errors
      .map((inner) => inner?.code)
      .filter((code): code is string => typeof code === "string" && code !== "");
  }
  return typeof record.code === "string" ? [record.code] : [];
};

export function classifyConnectError(
  error: TediousErrorLike | undefined,
  loginNumber?: number,
): DriverError {
  const codes = causeCodes(error);
  const message = error?.message ?? "the connection failed";
  if (error?.code === "EENCRYPT" || codes.some((code) => TLS_CODE.test(code))) {
    return new DriverError(message, { kind: "tls", code: error?.code });
  }
  if (error?.code === "ELOGIN") {
    return new DriverError(message, {
      kind: "login",
      number: selectLoginErrorNumber(loginNumber, error?.number),
      code: "ELOGIN",
    });
  }
  if (error?.code === "ETIMEOUT") {
    return new DriverError(message, { kind: "timeout", code: "ETIMEOUT" });
  }
  if (
    error?.code === "ESOCKET" ||
    error?.code === "EINSTLOOKUP" ||
    codes.some((code) => UNREACHABLE_CODE.has(code))
  ) {
    return new DriverError(message, {
      kind: "unreachable",
      code: error?.code,
      transient: codes.includes("ECONNRESET"),
    });
  }
  return new DriverError(message, { kind: "unreachable", code: error?.code, number: loginNumber });
}

const isConnectionLoss = (error: TediousErrorLike | undefined): boolean =>
  typeof error?.code === "string" &&
  (LOST_CODE.has(error.code) || TLS_CODE.test(error.code) || typeof error.syscall === "string");

export function classifyRequestError(error: TediousErrorLike | undefined): DriverError {
  const message = error?.message ?? "the request failed";
  if (error?.code === "ECANCEL" || error?.code === "ABORT_ERR") {
    return new DriverError(message, { kind: "cancel", code: "ECANCEL" });
  }
  if (error?.code === "ETIMEOUT") {
    return new DriverError(message, { kind: "timeout", code: "ETIMEOUT" });
  }
  if (isConnectionLoss(error)) {
    return new DriverError(message, { kind: "closed", code: error?.code });
  }
  return new DriverError(message, { kind: "server", number: error?.number, code: error?.code });
}
