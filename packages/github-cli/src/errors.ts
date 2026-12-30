export type GitHubCliErrorCode = "USAGE" | "PRECONDITION_FAILED" | "UPSTREAM_FAILED" | "ABORTED";

export interface DiagnosticPayload {
  readonly code: string;
  readonly error: string;
  readonly hint?: string | undefined;
}

export interface DiagnosticErrorOptions {
  readonly cause?: unknown;
  readonly noEffect?: boolean | undefined;
}

export class DiagnosticError<Code extends string = GitHubCliErrorCode> extends Error {
  readonly code: Code;
  readonly hint?: string | undefined;
  /** True only if the failed request certainly changed nothing: it was refused or never sent. */
  readonly noEffect?: boolean | undefined;

  constructor(code: Code, message: string, hint?: string, options?: DiagnosticErrorOptions) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "DiagnosticError";
    this.code = code;
    this.hint = hint;
    this.noEffect = options?.noEffect;
  }

  toDiagnostic(): DiagnosticPayload {
    return {
      code: this.code,
      error: this.message,
      ...(this.hint === undefined ? {} : { hint: this.hint }),
    };
  }
}

export function formatDiagnosticError(error: unknown): DiagnosticPayload {
  if (error instanceof DiagnosticError) {
    return error.toDiagnostic();
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: "UPSTREAM_FAILED", error: message };
}

export function exitCodeForError(error: unknown): number {
  if (error instanceof DiagnosticError) {
    if (error.code === "USAGE") {
      return 2;
    }
    if (error.code === "ABORTED") {
      return 130;
    }
  }
  return 1;
}

export function formatGhFailure(
  args: readonly string[],
  detail: string,
  noEffect = false,
): DiagnosticError {
  const lower = detail.toLowerCase();
  if (args[0] === "event" && lower.includes("unknown command")) {
    return new DiagnosticError(
      "PRECONDITION_FAILED",
      `gh event listen is unavailable (${detail}).`,
      "Enable the GitHub CLI event subscriptions preview for this account.",
    );
  }
  const message = `gh ${args[0] ?? ""} failed: ${detail}`;
  return new DiagnosticError("UPSTREAM_FAILED", message, undefined, { noEffect });
}
