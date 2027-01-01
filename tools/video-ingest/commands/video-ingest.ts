import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ignoreClosedPipe } from "@melodic-software/command-runtime/ignore-closed-pipe.ts";

import { defaultPolicy } from "../core/policy.ts";
import type { ProcessRunnerPort } from "../core/ports.ts";
import { createDefaultAsrAdapters } from "../node/asr-adapters.ts";
import { handleAcquire, handleFrames, handleTranscribe } from "../node/cli-commands.ts";
import {
  type CliRuntime,
  handleCleanCaptions,
  handleInspect,
  handlePreflight,
} from "../node/cli-queries.ts";
import { createFrameAdapter } from "../node/frame-adapter.ts";
import { createNodeBinaryProbe } from "../node/preflight.ts";
import { createProcessRunner } from "../node/process-runner.ts";
import { createThrottleLock } from "../node/throttle-lock.ts";
import { createYtDlpAdapter } from "../node/yt-dlp-adapter.ts";

export type { CliRuntime };

const USAGE = `video-ingest — acquire media, clean captions, transcribe audio, and sample frames

Queries (read-only):
  preflight [--json] [--with-contact-sheet] [--policy <file>]
  inspect <url-or-file> [--json]
  clean-captions <file> [--format vtt|text|json]

Commands (mutating):
  acquire <url> --out <dir> [--audio-only] [--captions-only] [--lang <code|en>] [--json]
  transcribe <media-file> [--out <file>] [--terms <csv>] [--engine <id>] [--json]
  frames <video-file> --out <dir> [--max-frames <n>] [--scene-threshold <n>]
         [--contact-sheet] [--tile <WxH>] [--json]

Exit codes: 0 success, 1 command failure, 2 missing dependency or invalid request
`;

export function createDefaultCliRuntime(
  runner: ProcessRunnerPort = createProcessRunner(),
): CliRuntime {
  const policy = defaultPolicy();
  return {
    policy,
    probePort: createNodeBinaryProbe(runner),
    mediaPort: createYtDlpAdapter(runner),
    framePort: createFrameAdapter(runner),
    throttlePort: createThrottleLock({ policy: policy.concurrency }),
    asrAdapters: createDefaultAsrAdapters(runner, policy.asr),
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
  };
}

export async function runCli(
  argv: readonly string[],
  rt: CliRuntime = createDefaultCliRuntime(),
): Promise<number> {
  const [command = "", ...rest] = argv;
  if (command === "" || command === "--help" || command === "-h" || command === "help") {
    rt.stdout(USAGE);
    return 0;
  }
  const handlers: Readonly<
    Record<string, (a: readonly string[], r: CliRuntime) => Promise<number>>
  > = {
    preflight: handlePreflight,
    inspect: handleInspect,
    "clean-captions": handleCleanCaptions,
    acquire: handleAcquire,
    transcribe: handleTranscribe,
    frames: handleFrames,
  };
  const handler = handlers[command];
  if (!handler) {
    rt.stderr(`Unknown subcommand "${command}". Run with --help for usage.\n`);
    return 2;
  }
  try {
    return await handler(rest, rt);
  } catch (error) {
    rt.stderr(`video-ingest: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ignoreClosedPipe();
  process.exitCode = await runCli(process.argv.slice(2));
}
