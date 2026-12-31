import rawDefaults from "./defaults.json" with { type: "json" };

export type AnnotationLevel = "failure" | "warning" | "notice";

export interface FailedChecksPolicy {
  readonly format: "failed-checks-policy";
  readonly version: 1;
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

export const defaultPolicy = (): FailedChecksPolicy => parsePolicy(rawDefaults);

export function parsePolicy(raw: unknown): FailedChecksPolicy {
  const doc = asRecord(raw, "failed-checks policy");
  const base = rawDefaults as FailedChecksPolicy;
  const logs = doc.logs === undefined ? {} : asRecord(doc.logs, "logs");
  const ann = doc.annotations === undefined ? {} : asRecord(doc.annotations, "annotations");

  const stripAnsi = logs.stripAnsi === undefined ? base.logs.stripAnsi : logs.stripAnsi;
  if (typeof stripAnsi !== "boolean") {
    throw new Error("logs.stripAnsi must be a boolean");
  }

  return {
    format: "failed-checks-policy",
    version: 1,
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
