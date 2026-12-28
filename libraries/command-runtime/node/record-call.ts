import { basename } from "node:path";

import { context, SpanStatusCode, trace } from "@opentelemetry/api";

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

// Why: nobody here knows the memory of a program with a process of its own, so only work that runsHere
// gets toolbox.memory.peak: the most bytes this process has had so far.
export async function recordCall<Answer>(call: Call<Answer>): Promise<Answer> {
  const { name, act, exitCodeOf, runsHere } = call;
  // Why: a tracer taken before the provider is set stays silent when npm installed the API twice.
  const span = trace.getTracer(tracerName).startSpan(name);
  // Why: a library could add arguments to the active span, so it gets one that keeps nothing.
  const silent = trace.wrapSpanContext(span.spanContext());
  let outcome: Outcome = { exitCode: failedExit, errorType: "" };
  try {
    const answer = await context.with(trace.setSpan(context.active(), silent), act);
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
}
