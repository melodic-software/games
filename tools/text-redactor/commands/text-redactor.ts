import { resolve } from "node:path";
import { text as readStreamText } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { ignoreClosedPipe } from "@melodic-software/command-runtime/ignore-closed-pipe.ts";

import { defaultPolicy } from "../core/policy.ts";
import type { ProcessRunnerPort } from "../core/ports.ts";
import {
  type CliRuntime,
  handleOcrScan,
  handlePreflight,
  handleRedact,
  handleScan,
} from "../node/cli-handlers.ts";
import { createGitleaksAdapter } from "../node/gitleaks-adapter.ts";
import { createOcrAdapter } from "../node/ocr-adapter.ts";
import { createBinaryProbe, EXIT_MISSING_DEPENDENCY } from "../node/preflight.ts";
import { createSubprocessRunner } from "../node/process-exec.ts";

export type { CliRuntime };

const USAGE = `text-redactor — redact secrets and PII from text, files, and optional OCR frames

Subcommands:
  preflight [--with-ocr] [--json]
  redact [--in <file>] [--out <file>] [--policy <file>] [--no-pii] [--json]
  scan [--in <file>] [--policy <file>] [--fail-on-findings] [--json]
  ocr-scan --in <image-or-video> [--fps <n>] [--max-frames <n>] [--policy <file>]
           [--fail-on-findings] [--json]

Exit codes: 0 success, 1 findings with --fail-on-findings or error, 2 missing dependency or invalid request
`;

export function createDefaultCliRuntime(
  runner: ProcessRunnerPort = createSubprocessRunner(),
): CliRuntime {
  return {
    policy: defaultPolicy(),
    probePort: createBinaryProbe(runner),
    gitleaksPort: createGitleaksAdapter(runner),
    makeOcrPort: (policy) => createOcrAdapter(runner, { policy }),
    readStdin: () => readStreamText(process.stdin),
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };
}

function isParseArgsError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("ERR_PARSE_ARGS_")
  );
}

async function dispatchSubcommand(
  subcommand: string,
  rest: readonly string[],
  rt: CliRuntime,
): Promise<number> {
  switch (subcommand) {
    case "":
    case "--help":
    case "-h":
    case "help":
      rt.stdout(USAGE);
      return 0;
    case "preflight":
      return handlePreflight(rest, rt);
    case "redact":
      return handleRedact(rest, rt);
    case "scan":
      return handleScan(rest, rt);
    case "ocr-scan":
      return handleOcrScan(rest, rt);
    default:
      rt.stderr(`Unknown subcommand "${subcommand}". Run with --help for usage.\n`);
      return EXIT_MISSING_DEPENDENCY;
  }
}

export async function runCli(
  argv: readonly string[],
  rt: CliRuntime = createDefaultCliRuntime(),
): Promise<number> {
  const [subcommand = "", ...rest] = argv;
  return dispatchSubcommand(subcommand, rest, rt).catch((error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    rt.stderr(`text-redactor: ${detail}\n`);
    return isParseArgsError(error) ? EXIT_MISSING_DEPENDENCY : 1;
  });
}

const entryArg = process.argv[1];
if (entryArg !== undefined && fileURLToPath(import.meta.url) === resolve(entryArg)) {
  ignoreClosedPipe();
  process.exitCode = await runCli(process.argv.slice(2));
}
