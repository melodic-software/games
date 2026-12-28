import { basename } from "node:path";

import { SpanStatusCode, trace } from "@opentelemetry/api";

/** The name under which calls are told, apart from the spans of other libraries. */
export const tracerName = "@melodic-software/command-runtime";
const failedExit = 1;
const bytesPerKibibyte = 1024;

interface Call<Answer> {
  readonly name: string;
  readonly act: () => Promise<Answer>;
  readonly exitCodeOf: (answer: Answer) => number;
  readonly runsHere: boolean;
}
interface Outcome {
  readonly exitCode: number;
  readonly errorType: string;
}

// Why: a message can quote a private argument, so only the kind of an error is recorded.
function outcomeOf(error: unknown): Outcome {
  const { code, name, exitCode = failedExit } = error as NodeJS.ErrnoException & Partial<Outcome>;
  return { exitCode, errorType: code ?? name };
}

/**
 * Tells one span per call, as in https://opentelemetry.io/docs/specs/semconv/cli/cli-spans/, but named
 * after the tool. `toolbox.memory.peak` is the most memory in bytes that this process has had so far,
 * without the programs that it started. It is left out unless the work `runsHere`, in this process.
 * The program that calls decides where spans go.
 */
export function recordCall<Answer>(call: Call<Answer>): Promise<Answer> {
  const { name, act, exitCodeOf, runsHere } = call;
  // Why: a tracer taken before the provider is set stays silent when npm installed the API twice.
  return trace.getTracer(tracerName).startActiveSpan(name, async (span) => {
    let outcome: Outcome = { exitCode: failedExit, errorType: "" };
    try {
      const answer = await act();
      const exitCode = exitCodeOf(answer);
      outcome = { exitCode, errorType: String(exitCode) };
      return answer;
    } catch (error) {
      outcome = outcomeOf(error);
      throw error;
    } finally {
      const { exitCode, errorType } = outcome;
      span.setAttributes({
        "process.executable.name": basename(process.execPath),
        "process.pid": process.pid,
        "process.exit.code": exitCode,
      });
      if (runsHere) {
        const peak = process.resourceUsage().maxRSS * bytesPerKibibyte;
        span.setAttribute("toolbox.memory.peak", peak);
      }
      if (exitCode !== 0) {
        span.setAttribute("error.type", errorType);
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end();
    }
  });
}
