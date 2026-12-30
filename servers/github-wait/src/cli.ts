import { parseArgs } from "node:util";

import {
  DiagnosticError,
  exitCodeForError,
  formatDiagnosticError,
} from "@melodic-software/github-cli";

import {
  DEFAULT_WAIT_SECONDS,
  type GitHubWaitInput,
  MAX_WAIT_SECONDS,
  waitForGitHub,
} from "./core.ts";
import type { GitHubWaitPort } from "./wait-types.ts";

const CLI_VERSION = "0.1.0";
const TIMED_OUT_EXIT_CODE = 124;

export const HELP_TEXT = `github-wait ${CLI_VERSION} — waits until a GitHub pull request or workflow run needs attention

Usage:
  github-wait --repo <o/r> --kind <pr|run> --id <num> [options]

Options:
  --event <name>      Return at the first of these pull request events instead (repeatable)
  --timeout <sec>     Longest wait in seconds, up to ${MAX_WAIT_SECONDS} (default: ${DEFAULT_WAIT_SECONDS})
  --no-status         Leave the status out of the answer
  --fail-on-timeout   Exit with ${TIMED_OUT_EXIT_CODE} when the wait times out
  -V, --version       Show version
  -h, --help          Show this help text

Prints JSON. Exit codes: 0 answered or timed out, 1 failed, 2 wrong usage, ${TIMED_OUT_EXIT_CODE} timed out with
--fail-on-timeout, 130 cancelled.
`;

const OPTIONS = {
  repo: { type: "string" },
  kind: { type: "string" },
  id: { type: "string" },
  event: { type: "string", multiple: true },
  timeout: { type: "string" },
  "no-status": { type: "boolean" },
  "fail-on-timeout": { type: "boolean" },
  version: { type: "boolean", short: "V" },
  help: { type: "boolean", short: "h" },
} as const;

export interface RunCliOptions {
  readonly github?: GitHubWaitPort | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly io?:
    | { readonly stdout: (text: string) => void; readonly stderr: (text: string) => void }
    | undefined;
}

function parseFlags(argv: readonly string[]) {
  try {
    return parseArgs({ args: [...argv], options: OPTIONS }).values;
  } catch (error) {
    throw new DiagnosticError(
      "USAGE",
      error instanceof Error ? error.message : String(error),
      'Run "github-wait --help" for usage.',
    );
  }
}

type Flags = ReturnType<typeof parseFlags>;

function requireFlag(flags: Flags, name: "repo" | "kind" | "id"): string {
  const value = flags[name]?.trim() ?? "";
  if (value === "") {
    throw new DiagnosticError("USAGE", `Missing required option --${name}`);
  }
  return value;
}

function parseIntFlag(raw: string, name: string): number {
  const value = /^\d+$/.test(raw) ? Number(raw) : 0;
  if (!Number.isSafeInteger(value) || value === 0) {
    throw new DiagnosticError("USAGE", `Option --${name} must be a positive integer; got "${raw}"`);
  }
  return value;
}

function requireKind(flags: Flags): GitHubWaitInput["kind"] {
  const kind = requireFlag(flags, "kind");
  if (kind !== "pr" && kind !== "run") {
    throw new DiagnosticError(
      "USAGE",
      `Invalid --kind "${kind}": expected pr or run.`,
      "Nothing reports the changes of an issue, so no wait can end on them.",
    );
  }
  return kind;
}

export async function runCli(
  argv: readonly string[],
  options: RunCliOptions = {},
): Promise<number> {
  const io = options.io ?? {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
  };
  try {
    const flags = parseFlags(argv);
    if (flags.help) {
      io.stdout(HELP_TEXT);
      return 0;
    }
    if (flags.version) {
      io.stdout(`github-wait ${CLI_VERSION}\n`);
      return 0;
    }
    const waited = await waitForGitHub(
      {
        repository: requireFlag(flags, "repo"),
        kind: requireKind(flags),
        id: parseIntFlag(requireFlag(flags, "id"), "id"),
        events: flags.event,
        timeoutSeconds:
          flags.timeout === undefined ? undefined : parseIntFlag(flags.timeout, "timeout"),
        fetchStatusAfter: !flags["no-status"],
        signal: options.signal,
      },
      options.github,
    );
    io.stdout(`${JSON.stringify(waited, null, 2)}\n`);
    return waited.timedOut && flags["fail-on-timeout"] ? TIMED_OUT_EXIT_CODE : 0;
  } catch (error) {
    io.stderr(`${JSON.stringify(formatDiagnosticError(error))}\n`);
    return exitCodeForError(error);
  }
}
