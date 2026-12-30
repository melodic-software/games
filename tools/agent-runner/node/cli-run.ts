import { resolve } from "node:path";

import {
  buildInvocation,
  isSafeModelName,
  isSandboxMode,
  mergeConfigs,
  parsePositiveInt,
} from "../core/config-merge.ts";
import type {
  AgentEvent,
  CapabilityAdvisory,
  ConfigWarning,
  ProcessExecResult,
  SandboxMode,
  StreamFormat,
} from "../core/ports.ts";
import { createStreamParser } from "../core/stream-parser.ts";
import { type CliRuntime, readCliOptions, rejectUsage, writeJson } from "./cli-handlers.ts";
import { EXIT_PRECONDITION, formatCapabilityAdvisory, formatMissingProvider } from "./preflight.ts";

interface ParsedRunFlags {
  readonly provider?: string | undefined;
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

function parseRunFlags(args: readonly string[], rt: CliRuntime): ParsedRunFlags | undefined {
  const flags = readCliOptions(args, {
    provider: { type: "string" },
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
    provider: flags.provider,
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

function resolvePrompt(req: ParsedRunFlags, rt: CliRuntime): Promise<string | undefined> {
  if (req.prompt !== undefined) {
    return Promise.resolve(req.prompt);
  }
  if (req.promptFile !== undefined) {
    return rt.readPromptFile(resolve(rt.cwd, req.promptFile));
  }
  return rt.readStdin();
}

function extractFinalText(events: readonly AgentEvent[]): string {
  const results = events.filter((event) => event.kind === "result" && event.text.length > 0);
  if (results.length > 0) {
    return results.map((event) => event.text).join("\n");
  }
  return events
    .filter((event) => event.kind === "message" && event.text.length > 0)
    .map((event) => event.text)
    .join("\n");
}

interface RunEmission {
  readonly ok: boolean;
  readonly providerId: string;
  readonly sandbox: SandboxMode;
  readonly streamFormat: StreamFormat;
  readonly outcome: ProcessExecResult;
  readonly strippedEnvVars: readonly string[];
  readonly advisories: readonly CapabilityAdvisory[];
  readonly warnings: readonly ConfigWarning[];
  readonly events: readonly AgentEvent[];
}

function emitRunResult(req: ParsedRunFlags, rt: CliRuntime, emission: RunEmission): void {
  const finalText = extractFinalText(emission.events);
  if (req.json) {
    writeJson(rt, {
      ok: emission.ok,
      provider: emission.providerId,
      sandbox: emission.sandbox,
      streamFormat: emission.streamFormat,
      exitCode: emission.outcome.exitCode,
      timedOut: emission.outcome.timedOut,
      strippedEnvVars: emission.strippedEnvVars,
      advisories: emission.advisories,
      warnings: emission.warnings,
      events: emission.events,
      finalText,
      stderr: emission.outcome.stderr,
    });
    return;
  }
  if (req.jsonl) {
    return;
  }
  if (finalText.length > 0) {
    rt.stdout(finalText.endsWith("\n") ? finalText : `${finalText}\n`);
  }
  if (!emission.ok && emission.outcome.stderr.trim().length > 0) {
    rt.stderr(`${emission.outcome.stderr.trim()}\n`);
  }
}

export async function handleRun(args: readonly string[], rt: CliRuntime): Promise<number> {
  const req = parseRunFlags(args, rt);
  if (req === undefined) {
    return EXIT_PRECONDITION;
  }
  const trusted = await rt.loadTrusted(req.configPath);
  if (req.sandbox === "unsandboxed" && !trusted.allowUnsandboxed) {
    return rejectUsage(
      rt,
      "--sandbox unsandboxed requires allowUnsandboxed=true in trusted config",
    );
  }
  const repoLoaded = await rt.loadRepo(req.cwd);
  const merged = mergeConfigs(trusted, repoLoaded.raw, {
    provider: req.provider,
    model: req.model,
    timeoutSeconds: req.timeoutSeconds,
    sandbox: req.sandbox,
    binaryPath: req.binaryPath,
    allowMeteredApi: req.allowMeteredApi,
  });
  const warnings = [...(repoLoaded.warning ? [repoLoaded.warning] : []), ...merged.warnings];
  for (const warning of warnings) {
    rt.stderr(`warning [${warning.code}]: ${warning.message}\n`);
  }
  const descriptor = rt.catalog.get(merged.effective.provider);
  if (descriptor === undefined) {
    return rejectUsage(rt, `unknown provider "${merged.effective.provider}"`);
  }
  const prompt = await resolvePrompt(req, rt);
  if (prompt === undefined || prompt.trim().length === 0) {
    return rejectUsage(rt, "run requires a non-empty prompt via --prompt, --prompt-file, or stdin");
  }
  const probeCheck = await rt.probe.probeProvider(descriptor, {
    env: rt.env,
    workspaceDir: req.cwd,
    binaryOverride: merged.effective.binaryOverride,
    binaryFromCli: merged.effective.binaryOverrideSource === "cli",
  });
  if (!probeCheck.ok) {
    if (req.json) {
      writeJson(rt, { ok: false, exitCode: EXIT_PRECONDITION, preflight: probeCheck });
    }
    rt.stderr(`${formatMissingProvider(probeCheck)}\n`);
    return EXIT_PRECONDITION;
  }
  for (const advisory of probeCheck.advisories) {
    rt.stderr(`${formatCapabilityAdvisory(advisory)}\n`);
  }
  const plan = buildInvocation(descriptor, {
    prompt,
    sandbox: merged.effective.sandbox,
    allowUnsandboxed: merged.effective.allowUnsandboxed,
    allowMeteredApi: merged.effective.allowMeteredApi,
    streamFormat: probeCheck.streamFormat,
    model: merged.effective.model,
    binaryOverride: probeCheck.resolvedPath,
    baseEnv: rt.env,
  });
  const parser = createStreamParser(plan.streamFormat);
  const events: AgentEvent[] = [];
  const collect = (batch: readonly AgentEvent[]): void => {
    for (const event of batch) {
      events.push(event);
      if (req.jsonl) {
        rt.stdout(`${JSON.stringify(event)}\n`);
      }
    }
  };
  const outcome = await rt.exec.run({
    command: plan.binary,
    args: plan.args,
    cwd: req.cwd,
    env: plan.env,
    stdinPayload: plan.stdinPayload,
    timeoutMs: merged.effective.timeoutSeconds * 1000,
    maxBytes: merged.effective.maxOutputBytes,
    onStdoutChunk: (chunk) => collect(parser.push(chunk)),
  });
  collect(parser.flush());
  const ok =
    !outcome.missingBinary &&
    !outcome.timedOut &&
    !outcome.aborted &&
    !outcome.truncated &&
    outcome.exitCode === 0;
  emitRunResult(req, rt, {
    ok,
    providerId: descriptor.id,
    sandbox: merged.effective.sandbox,
    streamFormat: plan.streamFormat,
    outcome,
    strippedEnvVars: plan.strippedEnvVars,
    advisories: probeCheck.advisories,
    warnings,
    events,
  });
  return ok ? 0 : 1;
}
