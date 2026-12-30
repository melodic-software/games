import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  isSafeModelName,
  isSandboxMode,
  PreconditionError,
  parsePositiveInt,
} from "../core/config-merge.ts";
import type { HarnessDescriptor, SandboxMode } from "../core/ports.ts";
import { type CliRuntime, readCliOptions, rejectUsage } from "./cli-handlers.ts";

export interface ParsedRunFlags {
  readonly harness?: string | undefined;
  readonly prompt?: string | undefined;
  readonly promptFile?: string | undefined;
  readonly cwd: string;
  readonly model?: string | undefined;
  readonly sandbox?: SandboxMode | undefined;
  readonly timeoutSeconds?: number | undefined;
  readonly binaryPath?: string | undefined;
  readonly configPath?: string | undefined;
  readonly allowMeteredApi: boolean;
  readonly json: boolean;
  readonly jsonl: boolean;
}

export interface ResolvedPrompt {
  readonly text: string;
  readonly source: "cli" | "file" | "stdin";
}

export interface MaterializedIsolation {
  readonly envOverlay: Readonly<Record<string, string>>;
  readonly cleanup: () => Promise<void>;
}

export function parseRunFlags(args: readonly string[], rt: CliRuntime): ParsedRunFlags | undefined {
  const flags = readCliOptions(args, {
    harness: { type: "string" },
    prompt: { type: "string" },
    "prompt-file": { type: "string" },
    cwd: { type: "string" },
    model: { type: "string" },
    sandbox: { type: "string" },
    timeout: { type: "string" },
    binary: { type: "string" },
    config: { type: "string" },
    "allow-metered-api": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    jsonl: { type: "boolean", default: false },
  });
  if (flags.json && flags.jsonl) {
    rejectUsage(rt, "run accepts at most one of --json or --jsonl");
    return undefined;
  }
  if (flags.prompt !== undefined && flags["prompt-file"] !== undefined) {
    rejectUsage(rt, "run accepts at most one of --prompt or --prompt-file");
    return undefined;
  }
  if (flags.sandbox !== undefined && !isSandboxMode(flags.sandbox)) {
    rejectUsage(
      rt,
      `invalid --sandbox "${flags.sandbox}" (use read-only, workspace-write, unsandboxed)`,
    );
    return undefined;
  }
  const timeoutSeconds = flags.timeout === undefined ? undefined : parsePositiveInt(flags.timeout);
  if (flags.timeout !== undefined && timeoutSeconds === undefined) {
    rejectUsage(rt, `invalid --timeout "${flags.timeout}" (must be a positive integer)`);
    return undefined;
  }
  if (flags.model !== undefined && !isSafeModelName(flags.model)) {
    rejectUsage(rt, `invalid --model "${flags.model}"`);
    return undefined;
  }
  return {
    harness: flags.harness,
    prompt: flags.prompt,
    promptFile: flags["prompt-file"],
    cwd: flags.cwd === undefined ? rt.cwd : resolve(rt.cwd, flags.cwd),
    model: flags.model,
    sandbox: flags.sandbox,
    timeoutSeconds,
    binaryPath: flags.binary,
    configPath: flags.config,
    allowMeteredApi: Boolean(flags["allow-metered-api"]),
    json: Boolean(flags.json),
    jsonl: Boolean(flags.jsonl),
  };
}

export async function resolvePrompt(
  req: ParsedRunFlags,
  rt: CliRuntime,
): Promise<ResolvedPrompt | undefined> {
  if (req.prompt !== undefined) {
    return { text: req.prompt, source: "cli" };
  }
  if (req.promptFile !== undefined) {
    try {
      const text = await rt.readPromptFile(resolve(rt.cwd, req.promptFile));
      return { text, source: "file" };
    } catch (error) {
      if (error instanceof PreconditionError) {
        throw error;
      }
      const detail = error instanceof Error ? error.message : String(error);
      throw new PreconditionError(`failed to read --prompt-file "${req.promptFile}": ${detail}`, {
        cause: error,
      });
    }
  }
  const piped = await rt.readStdin();
  return piped === undefined ? undefined : { text: piped, source: "stdin" };
}

export async function materializeIsolationSettings(
  descriptor: HarnessDescriptor,
): Promise<MaterializedIsolation> {
  const iso = descriptor.isolationSettingsFile;
  if (iso === undefined) {
    return { envOverlay: {}, cleanup: async () => {} };
  }
  const dir = await mkdtemp(join(tmpdir(), "agent-runner-iso-"));
  await chmod(dir, 0o700);
  const filePath = join(dir, "settings.json");
  await writeFile(filePath, `${JSON.stringify(iso.content, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  return {
    envOverlay: { [iso.envVar]: filePath },
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
}
