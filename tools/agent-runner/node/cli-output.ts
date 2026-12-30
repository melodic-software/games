import type {
  AgentEvent,
  CapabilityAdvisory,
  ConfigWarning,
  ProcessExecResult,
  SandboxMode,
  StreamFormat,
} from "../core/ports.ts";
import { type CliRuntime, writeJson } from "./cli-handlers.ts";

export interface RunEmission {
  readonly ok: boolean;
  readonly providerId: string;
  readonly sandbox: SandboxMode;
  readonly streamFormat: StreamFormat;
  readonly timeoutSeconds: number;
  readonly outcome: ProcessExecResult;
  readonly strippedEnvVars: readonly string[];
  readonly advisories: readonly CapabilityAdvisory[];
  readonly warnings: readonly ConfigWarning[];
  readonly events: readonly AgentEvent[];
}

export function extractFinalText(events: readonly AgentEvent[]): string {
  const results = events.filter((event) => event.kind === "result" && event.text.length > 0);
  if (results.length > 0) {
    return results.map((event) => event.text).join("\n");
  }
  return events
    .filter((event) => event.kind === "message" && event.text.length > 0)
    .map((event) => event.text)
    .join("\n");
}

function describeFailureCause(outcome: ProcessExecResult, timeoutSeconds: number): string {
  if (outcome.missingBinary) {
    return "provider binary missing";
  }
  if (outcome.timedOut) {
    return `timed out after ${timeoutSeconds}s`;
  }
  if (outcome.truncated) {
    return "output exceeded maxOutputBytes limit";
  }
  if (outcome.aborted) {
    return "interrupted";
  }
  return `child exited with code ${outcome.exitCode ?? "unknown"}`;
}

function emitFailureDiagnostic(rt: CliRuntime, emission: RunEmission): void {
  const cause = describeFailureCause(emission.outcome, emission.timeoutSeconds);
  const lines = [`agent-runner: ${emission.providerId} failed (${cause})`];
  for (const event of emission.events) {
    if (event.kind === "error" && event.text.trim().length > 0) {
      lines.push(`error event: ${event.text.trim()}`);
    }
  }
  const childStderr = emission.outcome.stderr.trim();
  if (childStderr.length > 0) {
    lines.push(childStderr);
  }
  rt.stderr(`${lines.join("\n")}\n`);
}

export function emitRunResult(
  modes: { readonly json: boolean; readonly jsonl: boolean },
  rt: CliRuntime,
  emission: RunEmission,
): void {
  const finalText = extractFinalText(emission.events);
  if (modes.json) {
    writeJson(rt, {
      ok: emission.ok,
      provider: emission.providerId,
      sandbox: emission.sandbox,
      streamFormat: emission.streamFormat,
      exitCode: emission.outcome.exitCode,
      timedOut: emission.outcome.timedOut,
      truncated: emission.outcome.truncated,
      strippedEnvVars: emission.strippedEnvVars,
      advisories: emission.advisories,
      warnings: emission.warnings,
      events: emission.events,
      finalText,
      stderr: emission.outcome.stderr,
    });
    return;
  }
  if (!modes.jsonl && finalText.length > 0) {
    rt.stdout(finalText.endsWith("\n") ? finalText : `${finalText}\n`);
  }
  if (!emission.ok) {
    emitFailureDiagnostic(rt, emission);
  }
}
