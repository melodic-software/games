import { tracerName } from "@melodic-software/command-runtime";
import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { ExportResultCode } from "@opentelemetry/core";
import { JsonTraceSerializer } from "@opentelemetry/otlp-transformer";
import { defaultResource, resourceFromAttributes } from "@opentelemetry/resources";
import { SimpleSpanProcessor, type SpanExporter, TracerProvider } from "@opentelemetry/sdk-trace";

import { addRecord } from "./call-records.ts";

/** One line per span, as in https://opentelemetry.io/docs/specs/otel/protocol/file-exporter/. */
function openExporter(): SpanExporter {
  let hasComplained = false;
  return {
    export: (spans, done) => {
      // Why: a library that a tool loads can tell spans too, and those can quote arguments.
      const calls = spans.filter((span) => span.instrumentationScope.name === tracerName);
      try {
        for (const call of calls) {
          addRecord(new TextDecoder().decode(JsonTraceSerializer.serializeRequest([call])));
        }
      } catch (error) {
        // Why: a call that cannot be recorded still has to give its answer.
        if (!hasComplained) {
          process.stderr.write(`This call was not recorded: ${(error as Error).message}\n`);
        }
        hasComplained = true;
      }
      done({ code: ExportResultCode.SUCCESS });
    },
    shutdown: async () => undefined,
  };
}

/** From here on every call is recorded, and one that another call makes points to that one. */
export function startRecording(): void {
  const provider = new TracerProvider({
    resource: defaultResource().merge(resourceFromAttributes({ "service.name": "toolbox" })),
    spanProcessors: [new SimpleSpanProcessor({ exporter: openExporter() })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(provider);
}
