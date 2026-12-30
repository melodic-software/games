import {
  DiagnosticError,
  type DiagnosticErrorOptions,
  type DiagnosticPayload,
  type GitHubCliErrorCode,
} from "@melodic-software/github-cli";

import type { Refusal } from "./placement-policy.ts";

export type CloudAgentErrorCode =
  | GitHubCliErrorCode
  | "CONFIG_INVALID"
  | "CONFIG_NOT_FOUND"
  | "ALLOWLIST_DENIED"
  | "POLICY_DENIED"
  | "CONFIRMATION_REQUIRED";

export class CloudAgentError extends DiagnosticError<CloudAgentErrorCode> {
  readonly unreachable?: boolean | undefined;
  readonly reasons?: readonly Refusal[] | undefined;

  constructor(
    code: CloudAgentErrorCode,
    message: string,
    hint?: string,
    options?: DiagnosticErrorOptions & {
      readonly unreachable?: boolean | undefined;
      readonly reasons?: readonly Refusal[] | undefined;
    },
  ) {
    super(code, message, hint, options);
    this.name = "CloudAgentError";
    this.unreachable = options?.unreachable;
    this.reasons = options?.reasons;
  }

  override toDiagnostic(): DiagnosticPayload & { readonly reasons?: readonly Refusal[] } {
    return {
      ...super.toDiagnostic(),
      ...(this.reasons === undefined ? {} : { reasons: this.reasons }),
    };
  }
}

export function toUnsentError(cause: unknown): CloudAgentError {
  const message = cause instanceof Error ? cause.message : String(cause);
  const options = { cause, noEffect: true };
  return cause instanceof CloudAgentError
    ? new CloudAgentError(cause.code, message, cause.hint, options)
    : new CloudAgentError("UPSTREAM_FAILED", message, undefined, options);
}

const PRE_CONNECT_UNREACHABLE_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const READ_ONLY_AMBIGUOUS_NETWORK_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "UND_ERR_SOCKET"]);

function extractFromErrorList(errors: readonly unknown[], seen: Set<unknown>): string {
  for (const inner of errors) {
    const code = extractNetworkErrorCode(inner, seen);
    if (code !== "") {
      return code;
    }
  }
  return "";
}

function extractNetworkErrorCode(error: unknown, seen: Set<unknown> = new Set()): string {
  if (typeof error !== "object" || error === null || seen.has(error)) {
    return "";
  }
  seen.add(error);
  const rec = error as {
    readonly code?: unknown;
    readonly cause?: unknown;
    readonly errors?: unknown;
  };
  const isNetworkError = !(error instanceof DiagnosticError);
  if (isNetworkError && typeof rec.code === "string" && rec.code !== "") {
    return rec.code;
  }
  const fromCause = rec.cause === undefined ? "" : extractNetworkErrorCode(rec.cause, seen);
  if (fromCause !== "") {
    return fromCause;
  }
  return Array.isArray(rec.errors) ? extractFromErrorList(rec.errors, seen) : "";
}

function isReadOnlyNetworkFailure(error: object, code: string): boolean {
  if (READ_ONLY_AMBIGUOUS_NETWORK_CODES.has(code)) {
    return true;
  }
  if (error instanceof TypeError && /fetch failed|network|connect/i.test(error.message)) {
    return true;
  }
  const name = "name" in error ? String((error as { name?: unknown }).name) : "";
  return name === "TimeoutError";
}

export function isConsoleUnreachableError(
  error: unknown,
  options?: { readonly mutating?: boolean | undefined },
): boolean {
  const mutating = Boolean(options?.mutating);
  if (error instanceof DiagnosticError) {
    if (error instanceof CloudAgentError && error.unreachable) {
      return true;
    }
    if (error.cause === undefined) {
      return false;
    }
    return isConsoleUnreachableError(error.cause, { mutating: error.noEffect ? false : mutating });
  }
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const code = extractNetworkErrorCode(error);
  if (PRE_CONNECT_UNREACHABLE_CODES.has(code)) {
    return true;
  }
  return !mutating && isReadOnlyNetworkFailure(error, code);
}

export function describeConsoleFallbackReason(error: unknown): string {
  const code = extractNetworkErrorCode(error);
  if (code !== "") {
    return `console unreachable (${code})`;
  }
  if (error instanceof Error && error.message.trim() !== "") {
    return `console unreachable (${error.message.slice(0, 120)})`;
  }
  return "console unreachable";
}
