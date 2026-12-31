import rawDefaults from "./defaults.json" with { type: "json" };

export type AnnotationLevel = "failure" | "warning" | "notice";

export interface PrMonitorPolicy {
  readonly format: "pr-monitor-policy";
  readonly version: 1;
  readonly defaultTimeoutSeconds: number;
  readonly polling: {
    readonly minIntervalSeconds: number;
    readonly defaultIntervalSeconds: number;
    readonly maxIntervalSeconds: number;
    readonly eventRecheckSeconds: number;
  };
  readonly logs: {
    readonly maxArchiveBytes: number;
    readonly defaultTailLines: number;
    readonly stripAnsi: boolean;
  };
  readonly annotations: { readonly defaultLevels: readonly AnnotationLevel[] };
}

const VALID_LEVELS: ReadonlySet<string> = new Set(["failure", "warning", "notice"]);

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function intIn(
  value: unknown,
  fallback: number,
  bounds: readonly [number, number],
  label: string,
): number {
  const actual = value === undefined ? fallback : value;
  const [min, max] = bounds;
  if (typeof actual !== "number" || !Number.isInteger(actual) || actual < min || actual > max) {
    throw new Error(`${label} must be an integer in [${min}, ${max}]`);
  }
  return actual;
}

function readLevels(
  value: unknown,
  fallback: readonly AnnotationLevel[],
): readonly AnnotationLevel[] {
  const actual = value === undefined ? fallback : value;
  if (!Array.isArray(actual) || actual.length === 0) {
    throw new Error("annotations.defaultLevels must be a non-empty array");
  }
  const unique: AnnotationLevel[] = [];
  for (const item of actual) {
    if (typeof item !== "string" || !VALID_LEVELS.has(item)) {
      throw new Error(`annotations.defaultLevels contains invalid level "${String(item)}"`);
    }
    if (!unique.includes(item as AnnotationLevel)) {
      unique.push(item as AnnotationLevel);
    }
  }
  return unique;
}

export const defaultPolicy = (): PrMonitorPolicy => parsePolicy(rawDefaults);

export function parsePolicy(raw: unknown): PrMonitorPolicy {
  const doc = asRecord(raw, "pr-monitor policy");
  const base = rawDefaults as PrMonitorPolicy;
  const poll = doc.polling === undefined ? {} : asRecord(doc.polling, "polling");
  const logs = doc.logs === undefined ? {} : asRecord(doc.logs, "logs");
  const ann = doc.annotations === undefined ? {} : asRecord(doc.annotations, "annotations");

  const minIntervalSeconds = intIn(
    poll.minIntervalSeconds,
    base.polling.minIntervalSeconds,
    [1, 3600],
    "polling.minIntervalSeconds",
  );
  const maxIntervalSeconds = intIn(
    poll.maxIntervalSeconds,
    base.polling.maxIntervalSeconds,
    [minIntervalSeconds, 3600],
    "polling.maxIntervalSeconds",
  );
  const defaultIntervalSeconds = intIn(
    poll.defaultIntervalSeconds,
    base.polling.defaultIntervalSeconds,
    [minIntervalSeconds, maxIntervalSeconds],
    "polling.defaultIntervalSeconds",
  );
  const stripAnsi = logs.stripAnsi === undefined ? base.logs.stripAnsi : logs.stripAnsi;
  if (typeof stripAnsi !== "boolean") {
    throw new Error("logs.stripAnsi must be a boolean");
  }

  return {
    format: "pr-monitor-policy",
    version: 1,
    defaultTimeoutSeconds: intIn(
      doc.defaultTimeoutSeconds,
      base.defaultTimeoutSeconds,
      [1, 86_400],
      "defaultTimeoutSeconds",
    ),
    polling: {
      minIntervalSeconds,
      defaultIntervalSeconds,
      maxIntervalSeconds,
      eventRecheckSeconds: intIn(
        poll.eventRecheckSeconds,
        base.polling.eventRecheckSeconds,
        [5, 600],
        "polling.eventRecheckSeconds",
      ),
    },
    logs: {
      maxArchiveBytes: intIn(
        logs.maxArchiveBytes,
        base.logs.maxArchiveBytes,
        [1024, 268_435_456],
        "logs.maxArchiveBytes",
      ),
      defaultTailLines: intIn(
        logs.defaultTailLines,
        base.logs.defaultTailLines,
        [1, 10_000],
        "logs.defaultTailLines",
      ),
      stripAnsi,
    },
    annotations: { defaultLevels: readLevels(ann.defaultLevels, base.annotations.defaultLevels) },
  };
}
