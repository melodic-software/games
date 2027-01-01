import type {
  AgentEvent,
  CapabilityAdvisory,
  ConfigWarning,
  ProcessExecResult,
  SandboxMode,
  StreamFormat,
} from "../core/ports.ts";
import { escapeControlChars } from "../core/repo-config.ts";
import { extractFinalText } from "../core/stream-parser.ts";
import { type CliRuntime, writeJson } from "./cli-handlers.ts";

export { extractFinalText };

export interface RunEmission {
  readonly ok: boolean;
  readonly harnessId: string;
  readonly sandbox: SandboxMode;
  readonly streamFormat: StreamFormat;
  readonly timeoutSeconds: number;
  readonly outcome: ProcessExecResult;
  readonly strippedEnvVars: readonly string[];
  readonly advisories: readonly CapabilityAdvisory[];
  readonly warnings: readonly ConfigWarning[];
  readonly events: readonly AgentEvent[];
}

function describeFailureCause(outcome: ProcessExecResult, timeoutSeconds: number): string {
  if (outcome.missingBinary) {
    return "harness binary missing";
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
  if (outcome.signal !== null) {
    return `child killed by ${outcome.signal}`;
  }
  return `child exited with code ${outcome.exitCode ?? "unknown"}`;
}

function sanitizeTerminalText(text: string): string {
  return escapeControlChars(text, { preserveWhitespace: true });
}

function emitFailureDiagnostic(rt: CliRuntime, emission: RunEmission): void {
  const cause = describeFailureCause(emission.outcome, emission.timeoutSeconds);
  const lines = [`headless-agent: ${emission.harnessId} failed (${cause})`];
  for (const event of emission.events) {
    if (event.kind === "error" && event.text.trim().length > 0) {
      lines.push(`error event: ${sanitizeTerminalText(event.text.trim())}`);
    }
  }
  const childStderr = emission.outcome.stderr.trim();
  if (childStderr.length > 0) {
    lines.push(sanitizeTerminalText(childStderr));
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
      harness: emission.harnessId,
      sandbox: emission.sandbox,
      streamFormat: emission.streamFormat,
      exitCode: emission.outcome.exitCode,
      signal: emission.outcome.signal,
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
    const safeText = sanitizeTerminalText(finalText);
    rt.stdout(safeText.endsWith("\n") ? safeText : `${safeText}\n`);
  }
  if (!emission.ok) {
    emitFailureDiagnostic(rt, emission);
  }
}
