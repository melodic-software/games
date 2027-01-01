import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ignoreClosedPipe } from "@melodic-software/command-runtime/ignore-closed-pipe.ts";

import { defaultPolicy } from "../core/policy.ts";
import { handleKeygen, handlePull } from "../node/cli-commands.ts";
import {
  type CliRuntime,
  handleDecrypt,
  handleList,
  handlePreflight,
} from "../node/cli-queries.ts";
import { createGhArtifactAdapter } from "../node/gh-artifact-adapter.ts";
import { createKeyLoader } from "../node/key-loader.ts";
import { createBinaryProbe } from "../node/preflight.ts";
import { createProcessRunner } from "../node/process-runner.ts";

export type { CliRuntime };

const HELP_TEXT = [
  "lane-transcript-pull — pull and decrypt sealed CI lane transcripts on demand",
  "",
  "Queries (read-only):",
  "  preflight [--json] [--policy <file>]",
  "  list --repo <owner/name> [--run <id>] [--limit <n>] [--json]",
  "  decrypt --in <file> [--run <id>] [--job <id>] [--payload <name>]",
  "          [--key-file <path>] [--out <path>] [--gunzip] [--json]",
  "",
  "Commands (mutating):",
  "  pull --repo <owner/name> (--run <id> | --artifact <id>) [--key-file <path>]",
  "       [--out <dir>] [--keep-gzip] [--json]",
  "  keygen --out-dir <dir> [--json]",
  "",
  "Exit codes: 0 success, 1 command failure, 2 missing dependency or invalid request",
  "",
].join("\n");

function buildRuntime(): CliRuntime {
  const runner = createProcessRunner();
  const policy = defaultPolicy();
  return {
    policy,
    probePort: createBinaryProbe(runner, process.env),
    artifactPort: createGhArtifactAdapter(runner, policy.commandTimeoutMs),
    keyPort: createKeyLoader(process.env),
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };
}

export async function runCli(
  argv: readonly string[],
  runtime: CliRuntime = buildRuntime(),
): Promise<number> {
  const subcommand = argv[0] ?? "";
  const flags = argv.slice(1);
  try {
    switch (subcommand) {
      case "":
      case "-h":
      case "--help":
      case "help":
        runtime.stdout(HELP_TEXT);
        return 0;
      case "preflight":
        return await handlePreflight(flags, runtime);
      case "list":
        return await handleList(flags, runtime);
      case "decrypt":
        return await handleDecrypt(flags, runtime);
      case "pull":
        return await handlePull(flags, runtime);
      case "keygen":
        return await handleKeygen(flags, runtime);
      default:
        runtime.stderr(`Unknown subcommand "${subcommand}". Run with --help for usage.\n`);
        return 2;
    }
  } catch (caught) {
    runtime.stderr(
      `lane-transcript-pull: ${caught instanceof Error ? caught.message : String(caught)}\n`,
    );
    const code = (caught as NodeJS.ErrnoException | undefined)?.code;
    return typeof code === "string" && code.startsWith("ERR_PARSE_ARGS_") ? 2 : 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url) {
  ignoreClosedPipe();
  process.exitCode = await runCli(process.argv.slice(2));
}
