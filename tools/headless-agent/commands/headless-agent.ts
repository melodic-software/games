import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { text as readStreamText } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { ignoreClosedPipe } from "@melodic-software/command-runtime/ignore-closed-pipe.ts";

import { createBuiltinCatalog } from "../core/harness-catalog.ts";
import { PreconditionError } from "../core/invocation.ts";
import { type CliRuntime, handleHarnesses, handlePreflight } from "../node/cli-handlers.ts";
import { handleRun } from "../node/cli-run.ts";
import { loadTrustedPolicyFile, loadUntrustedRepoConfigFile } from "../node/config-loader.ts";
import { createNodeCapabilityProbe, EXIT_PRECONDITION } from "../node/preflight.ts";
import { createNodeProcessExec } from "../node/process-exec.ts";

export type { CliRuntime };

const USAGE = `headless-agent — headless coding agent harness dispatcher with strict trust boundaries

Subcommands:
  harnesses [--json]
  preflight [--harness <id> [--binary <path>]] [--cwd <dir>] [--config <path>] [--json]
  run --harness <codex|gemini|claude|antigravity> (--prompt <text> | --prompt-file <path> | stdin)
      [--cwd <dir>] [--model <name>] [--sandbox read-only|workspace-write|unsandboxed]
      [--timeout <sec>] [--binary <path>] [--config <path>] [--allow-metered-api] [--jsonl | --json]

Trust & billing defaults:
  - Trusted config: XDG_CONFIG_HOME/headless-agent/config.json (or --config). Relative XDG_CONFIG_HOME is ignored.
  - Untrusted repo config (.headless-agent.json) may only lower sandbox privilege and cannot set binaries, unsandboxed mode, or switch harnesses without trusted policy opt-in.
  - Child environments use an allowlist; metered API key and cloud-provider billing variables are stripped unless --allow-metered-api is passed.
  - Harnesses that only accept prompts via argv (e.g. antigravity) expose prompt text in process listings (ps / /proc) and enforce a 64 KiB argv byte limit.
  - In preflight, --binary requires --harness.

Exit codes: 0 success, 1 child failure or timeout, 2 missing harness binary, invalid flags, or policy refusal
`;

async function readPipedStdin(): Promise<string | undefined> {
  if (process.stdin.isTTY) {
    return undefined;
  }
  const content = await readStreamText(process.stdin);
  return content.length > 0 ? content : undefined;
}

export function createDefaultCliRuntime(): CliRuntime {
  const exec = createNodeProcessExec();
  return {
    catalog: createBuiltinCatalog(),
    exec,
    probe: createNodeCapabilityProbe(exec),
    env: process.env,
    cwd: process.cwd(),
    loadTrusted: (explicitPath, workspaceTrustRoot) =>
      loadTrustedPolicyFile(process.env, explicitPath, workspaceTrustRoot),
    loadRepo: loadUntrustedRepoConfigFile,
    readPromptFile: (filePath) => readFile(filePath, "utf8"),
    readStdin: readPipedStdin,
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };
}

const ROUTES = new Map<string, (args: readonly string[], rt: CliRuntime) => Promise<number>>([
  ["harnesses", handleHarnesses],
  ["preflight", handlePreflight],
  ["run", handleRun],
]);

export async function runCli(
  argv: readonly string[],
  rt: CliRuntime = createDefaultCliRuntime(),
): Promise<number> {
  const command = argv[0] ?? "";
  if (command === "" || command === "help" || command === "-h" || command === "--help") {
    rt.stdout(USAGE);
    return 0;
  }
  const action = ROUTES.get(command);
  if (action === undefined) {
    rt.stderr(`headless-agent: unknown subcommand "${command}". Run with --help for usage.\n`);
    return EXIT_PRECONDITION;
  }
  try {
    return await action(argv.slice(1), rt);
  } catch (caught) {
    const detail = caught instanceof Error ? caught.message : String(caught);
    rt.stderr(`headless-agent: ${detail}\n`);
    if (caught instanceof PreconditionError) {
      return EXIT_PRECONDITION;
    }
    const errCode =
      typeof caught === "object" && caught !== null && "code" in caught
        ? String((caught as { readonly code?: unknown }).code)
        : "";
    return errCode.startsWith("ERR_PARSE_ARGS_") ? EXIT_PRECONDITION : 1;
  }
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (entryPath === fileURLToPath(import.meta.url)) {
  ignoreClosedPipe();
  process.exitCode = await runCli(process.argv.slice(2));
}
