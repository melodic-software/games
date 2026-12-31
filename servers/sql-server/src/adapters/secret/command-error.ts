export const SOFT_EXIT_CODE = 75;

export const SECRET_COMMAND_CODES = Object.freeze([
  "secret-command-invalid",
  "secret-command-relative",
  "secret-command-batch",
  "secret-command-spawn-failed",
  "secret-command-timeout",
  "secret-command-timeout-unclean",
  "secret-command-soft-exit",
  "secret-command-exit",
  "secret-command-signal",
  "secret-command-output-too-large",
  "secret-command-output-empty",
  "secret-command-output-lines",
  "secret-command-abandoned",
  "secret-command-closed",
] as const);

export type SecretCommandCode = (typeof SECRET_COMMAND_CODES)[number];

const SOFT = new Set<SecretCommandCode>(["secret-command-timeout", "secret-command-soft-exit"]);

const HINTS: Readonly<Partial<Record<SecretCommandCode, string>>> = {
  "secret-command-batch":
    "point the command at an executable, or at a script run by an absolute node or pwsh path",
  "secret-command-relative": "make the first command element an absolute path",
};

export interface SecretCommandErrorOptions {
  readonly label?: string | undefined;
  readonly exitCode?: number | null;
  readonly signal?: NodeJS.Signals | string | null;
  readonly timedOut?: boolean;
}

export class SecretCommandError extends Error {
  readonly code: SecretCommandCode;
  readonly soft: boolean;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | string | null;
  readonly timedOut: boolean;
  readonly label: string;

  constructor(
    code: SecretCommandCode,
    { label, exitCode = null, signal = null, timedOut = false }: SecretCommandErrorOptions = {},
  ) {
    const reference = typeof label === "string" && label !== "" ? label : "an unnamed reference";
    const facts = `exit code ${exitCode ?? "none"}, signal ${signal ?? "none"}, timed out ${timedOut ? "yes" : "no"}`;
    const hint = HINTS[code] === undefined ? "" : `; ${HINTS[code]}`;
    super(`the secret command for ${reference} failed: ${code} (${facts})${hint}`);
    this.name = "SecretCommandError";
    this.code = code;
    this.soft = SOFT.has(code);
    this.exitCode = exitCode;
    this.signal = signal;
    this.timedOut = timedOut;
    this.label = reference;
  }
}

export type ParsedCommandOutput =
  | { readonly ok: true; readonly value: string }
  | {
      readonly ok: false;
      readonly code: SecretCommandCode;
      readonly details: SecretCommandErrorOptions;
    };

export function parseCommandOutput(
  chunks: readonly Buffer[],
  exitCode: number | null,
  signal: NodeJS.Signals | string | null,
): ParsedCommandOutput {
  if (signal) {
    return { ok: false, code: "secret-command-signal", details: { signal } };
  }
  if (exitCode === SOFT_EXIT_CODE) {
    return { ok: false, code: "secret-command-soft-exit", details: { exitCode } };
  }
  if (exitCode !== 0) {
    return { ok: false, code: "secret-command-exit", details: { exitCode } };
  }
  const text = Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "");
  if (text === "") {
    return { ok: false, code: "secret-command-output-empty", details: { exitCode } };
  }
  if (/[\r\n]/.test(text)) {
    return { ok: false, code: "secret-command-output-lines", details: { exitCode } };
  }
  return { ok: true, value: text };
}
