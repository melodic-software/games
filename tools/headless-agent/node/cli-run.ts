import { buildInvocation, mergeConfigs, PreconditionError } from "../core/config-merge.ts";
import type {
  AgentEvent,
  ConfigWarning,
  EffectiveConfig,
  HarnessDescriptor,
  InvocationPlan,
} from "../core/ports.ts";
import { createStreamParser } from "../core/stream-parser.ts";
import { type CliRuntime, rejectUsage, writeJson } from "./cli-handlers.ts";
import { emitRunResult } from "./cli-output.ts";
import { type ParsedRunFlags, parseRunFlags, resolvePrompt } from "./cli-run-flags.ts";
import { materializeIsolationSettings } from "./isolation.ts";
import {
  assertExistingDirectory,
  EXIT_PRECONDITION,
  formatCapabilityAdvisory,
  formatMissingHarness,
  resolveWorkspaceTrustRoot,
  sanitizeEnvWithPath,
} from "./preflight.ts";

function emitWarning(rt: CliRuntime, warning: ConfigWarning): void {
  rt.stderr(`warning [${warning.code}]: ${warning.message}\n`);
}

function buildInvocationPlan(
  descriptor: HarnessDescriptor,
  req: ParsedRunFlags,
  rt: CliRuntime,
  trustRoot: string,
  input: Omit<Parameters<typeof buildInvocation>[1], "baseEnv">,
): InvocationPlan | undefined {
  try {
    const baseEnv = sanitizeEnvWithPath(rt.env, trustRoot);
    return buildInvocation(descriptor, { ...input, baseEnv });
  } catch (error) {
    if (error instanceof PreconditionError) {
      if (req.json) {
        writeJson(rt, {
          ok: false,
          exitCode: EXIT_PRECONDITION,
          error: error.message,
        });
      }
      rt.stderr(`headless-agent: ${error.message}\n`);
      return undefined;
    }
    throw error;
  }
}

async function runPreparedPlan(
  req: ParsedRunFlags,
  rt: CliRuntime,
  context: {
    readonly descriptor: HarnessDescriptor;
    readonly effective: EffectiveConfig;
    readonly plan: InvocationPlan;
    readonly warnings: readonly ConfigWarning[];
    readonly advisories: Parameters<typeof emitRunResult>[2]["advisories"];
  },
): Promise<number> {
  const isolation = await materializeIsolationSettings(context.descriptor);
  const parser = createStreamParser(context.plan.streamFormat);
  const events: AgentEvent[] = [];
  const collect = (batch: readonly AgentEvent[]): void => {
    for (const event of batch) {
      events.push(event);
      if (req.jsonl) {
        rt.stdout(`${JSON.stringify(event)}\n`);
      }
    }
  };
  let outcome: Awaited<ReturnType<CliRuntime["exec"]["run"]>>;
  try {
    outcome = await rt.exec.run({
      command: context.plan.binary,
      args: context.plan.args,
      cwd: req.cwd,
      env: { ...context.plan.env, ...isolation.envOverlay },
      stdinPayload: context.plan.stdinPayload,
      timeoutMs: context.effective.timeoutSeconds * 1000,
      maxBytes: context.effective.maxOutputBytes,
      onStdoutChunk: (chunk) => collect(parser.push(chunk)),
    });
  } finally {
    await isolation.cleanup();
  }
  collect(parser.flush());
  const ok =
    !outcome.missingBinary &&
    !outcome.timedOut &&
    !outcome.aborted &&
    !outcome.truncated &&
    outcome.exitCode === 0;
  emitRunResult(req, rt, {
    ok,
    harnessId: context.descriptor.id,
    sandbox: context.effective.sandbox,
    streamFormat: context.plan.streamFormat,
    timeoutSeconds: context.effective.timeoutSeconds,
    outcome,
    strippedEnvVars: context.plan.strippedEnvVars,
    advisories: context.advisories,
    warnings: context.warnings,
    events,
  });
  return ok ? 0 : 1;
}

export async function handleRun(args: readonly string[], rt: CliRuntime): Promise<number> {
  const req = parseRunFlags(args, rt);
  if (req === undefined) {
    return EXIT_PRECONDITION;
  }
  assertExistingDirectory(req.cwd);
  const trustRoot = resolveWorkspaceTrustRoot(req.cwd);
  const trusted = await rt.loadTrusted(req.configPath, trustRoot);
  if (req.sandbox === "unsandboxed" && !trusted.allowUnsandboxed) {
    return rejectUsage(
      rt,
      "--sandbox unsandboxed requires allowUnsandboxed=true in trusted config",
    );
  }
  const repoLoaded = await rt.loadRepo(req.cwd);
  const merged = mergeConfigs(trusted, repoLoaded.raw, {
    harness: req.harness,
    model: req.model,
    timeoutSeconds: req.timeoutSeconds,
    sandbox: req.sandbox,
    binaryPath: req.binaryPath,
    allowMeteredApi: req.allowMeteredApi,
  });
  const warnings: ConfigWarning[] = [
    ...(repoLoaded.warning ? [repoLoaded.warning] : []),
    ...merged.warnings,
  ];
  for (const warning of warnings) {
    emitWarning(rt, warning);
  }
  const descriptor = rt.catalog.get(merged.effective.harness);
  if (descriptor === undefined) {
    return rejectUsage(rt, `unknown harness "${merged.effective.harness}"`);
  }
  const prompt = await resolvePrompt(req, rt);
  if (prompt === undefined || prompt.text.trim().length === 0) {
    return rejectUsage(rt, "run requires a non-empty prompt via --prompt, --prompt-file, or stdin");
  }
  if (descriptor.promptDelivery !== "stdin" && prompt.source !== "cli") {
    const exposureWarning: ConfigWarning = {
      code: "argv_prompt_exposure",
      key: "prompt",
      message: `harness "${descriptor.id}" delivers prompts via argv; prompt content from ${prompt.source} may be visible to other local users in process listings`,
    };
    warnings.push(exposureWarning);
    emitWarning(rt, exposureWarning);
  }
  const probeCheck = await rt.probe.probeHarness(descriptor, {
    env: rt.env,
    workspaceDir: trustRoot,
    binaryOverride: merged.effective.binaryOverride,
    binaryFromCli: merged.effective.binaryOverrideSource === "cli",
  });
  if (!probeCheck.ok) {
    if (req.json) {
      writeJson(rt, {
        ok: false,
        exitCode: EXIT_PRECONDITION,
        preflight: probeCheck,
      });
    }
    rt.stderr(`${formatMissingHarness(probeCheck)}\n`);
    return EXIT_PRECONDITION;
  }
  for (const advisory of probeCheck.advisories) {
    rt.stderr(`${formatCapabilityAdvisory(advisory)}\n`);
  }
  const plan = buildInvocationPlan(descriptor, req, rt, trustRoot, {
    prompt: prompt.text,
    sandbox: merged.effective.sandbox,
    allowUnsandboxed: merged.effective.allowUnsandboxed,
    allowMeteredApi: merged.effective.allowMeteredApi,
    streamFormat: probeCheck.streamFormat,
    model: merged.effective.model,
    binaryOverride: probeCheck.resolvedPath,
  });
  if (plan === undefined) {
    return EXIT_PRECONDITION;
  }
  return runPreparedPlan(req, rt, {
    descriptor,
    effective: merged.effective,
    plan,
    warnings,
    advisories: probeCheck.advisories,
  });
}
