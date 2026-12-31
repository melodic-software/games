import { resolve } from "node:path";
import { setTimeout as sleepDelay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { DiagnosticError } from "@melodic-software/github-cli/src";

import { defaultPolicy } from "../core/policy.ts";
import type { MonitorClockPort } from "../core/ports.ts";
import { handleAnnotations } from "../node/cli-annotations.ts";
import { type CliRuntime, handleFailedLogs, handlePreflight } from "../node/cli-handlers.ts";
import { handleWatch } from "../node/cli-watch.ts";
import { createGitHubAdapter } from "../node/github-adapter.ts";
import { createNodeProcessRunner, EXIT_PRECONDITION } from "../node/preflight.ts";

export type { CliRuntime };

const USAGE = `pr-monitor — read-only pull request watch, failed CI logs, and check-run annotations

Subcommands:
  preflight [--json]
  watch --repo <owner/name> --pr <n>[,<n>...] [--mode any|all] [--timeout <sec>]
        [--interval <sec>] [--policy <file>] [--json]
  failed-logs --repo <owner/name> (--run <id> | --pr <n>) [--job <id>] [--tail <lines>]
              [--no-strip-ansi] [--policy <file>] [--json]
  annotations --repo <owner/name> (--pr <n> | --sha <sha>) [--level failure,warning]
              [--jsonl | --json] [--policy <file>]

Exit codes: 0 success, 1 timeout or upstream error, 2 missing gh dependency or invalid flags
`;

const systemClock: MonitorClockPort = {
  now: () => Date.now(),
  async sleep(ms, signal) {
    if (ms > 0) {
      await sleepDelay(ms, undefined, signal === undefined ? {} : { signal });
    }
  },
};

export function createDefaultCliRuntime(): CliRuntime {
  const runner = createNodeProcessRunner();
  const github = createGitHubAdapter({ processRunner: runner });
  return {
    policy: defaultPolicy(),
    runner,
    env: process.env,
    prRead: github.prRead,
    eventStream: github.eventStream,
    logArchive: github.logArchive,
    clock: systemClock,
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };
}

const isUsageError = (error: unknown): boolean =>
  (error instanceof DiagnosticError && error.code === "USAGE") ||
  (typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("ERR_PARSE_ARGS_"));

const HELP_TOKENS: ReadonlySet<string> = new Set(["", "--help", "-h", "help"]);

const SUBCOMMANDS: Readonly<
  Record<string, (args: readonly string[], rt: CliRuntime) => Promise<number>>
> = {
  preflight: handlePreflight,
  watch: handleWatch,
  "failed-logs": handleFailedLogs,
  annotations: handleAnnotations,
};

async function dispatch(
  subcommand: string,
  rest: readonly string[],
  rt: CliRuntime,
): Promise<number> {
  if (HELP_TOKENS.has(subcommand)) {
    rt.stdout(USAGE);
    return 0;
  }
  const handler = SUBCOMMANDS[subcommand];
  if (handler === undefined) {
    rt.stderr(`pr-monitor: unknown subcommand "${subcommand}". Run with --help for usage.\n`);
    return EXIT_PRECONDITION;
  }
  return handler(rest, rt);
}

export async function runCli(
  argv: readonly string[],
  rt: CliRuntime = createDefaultCliRuntime(),
): Promise<number> {
  const [subcommand = "", ...rest] = argv;
  return dispatch(subcommand, rest, rt).then(
    (code) => code,
    (error: unknown) => {
      const msg = error instanceof Error ? error.message : String(error);
      rt.stderr(`pr-monitor: ${msg}\n`);
      return isUsageError(error) ? EXIT_PRECONDITION : 1;
    },
  );
}

const mainPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (mainPath === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
