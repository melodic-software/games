const TEMPDB = 2;

export interface CounterRowInput {
  readonly databaseId: unknown;
  readonly records: unknown;
  readonly bytes: unknown;
}

export interface ResultSetShape {
  readonly columns: string[];
  readonly rowCount: number;
}

interface BatchObservationInput {
  readonly completed: unknown;
  readonly after: unknown;
  readonly resultSets: unknown;
}

interface BatchSignature {
  readonly completed: boolean;
  readonly records: Record<number, number>;
  readonly bytes: Record<number, number>;
  readonly resultSets: ResultSetShape[];
}

export interface ScriptSignature {
  readonly batches: BatchSignature[];
}

export interface AdvisoryByteDifference {
  readonly batch: number;
  readonly databaseId: number;
  readonly dry: number | undefined;
  readonly commit: number | undefined;
}

type SignatureDifference =
  | {
      readonly batch: number;
      readonly kind: "incomplete";
      readonly dry: boolean;
      readonly commit: boolean;
    }
  | {
      readonly batch: number;
      readonly kind: "records";
      readonly databaseId: number;
      readonly dry: number;
      readonly commit: number;
    }
  | {
      readonly batch: number;
      readonly kind: "result-sets";
      readonly dry: ResultSetShape[];
      readonly commit: ResultSetShape[];
    }
  | {
      readonly batch: number;
      readonly kind: "batch-count";
      readonly dry: number;
      readonly commit: number;
    };

export type SignatureComparison =
  | { readonly match: true; readonly advisory: AdvisoryByteDifference[] }
  | {
      readonly match: false;
      readonly differences: SignatureDifference[];
      readonly dry: ScriptSignature;
      readonly commit: ScriptSignature;
      readonly advisory: AdvisoryByteDifference[];
    };

function count(value: unknown, name: string): number {
  let number: number;
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new TypeError(`${name} must be an integer`);
    }
    number = value;
  } else if (typeof value === "string" && /^[0-9]+$/.test(value)) {
    number = Number(value);
  } else {
    throw new TypeError(`${name} must be a non-negative integer or a decimal integer string`);
  }
  if (number < 0 || !Number.isSafeInteger(number)) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
  return number;
}

function readReading(
  reading: unknown,
): Map<number, { readonly records: number; readonly bytes: number }> {
  if (!Array.isArray(reading)) {
    throw new TypeError("a counter reading must be an array of rows");
  }
  const rows = new Map<number, { readonly records: number; readonly bytes: number }>();
  for (const row of reading) {
    if (row === null || typeof row !== "object") {
      throw new TypeError("a counter reading row must be an object");
    }
    const entry = row as CounterRowInput;
    const databaseId = count(entry.databaseId, "databaseId");
    if (rows.has(databaseId)) {
      throw new TypeError("a counter reading holds one row per databaseId");
    }
    rows.set(databaseId, {
      records: count(entry.records, "records"),
      bytes: count(entry.bytes, "bytes"),
    });
  }
  return rows;
}

function readShapes(resultSets: unknown): ResultSetShape[] {
  if (!Array.isArray(resultSets)) {
    throw new TypeError("resultSets must be an array");
  }
  return resultSets.map((set) => {
    const shape = typeof set === "object" && set !== null ? (set as Record<string, unknown>) : {};
    const columns = shape.columns;
    if (!Array.isArray(columns) || !columns.every((column) => typeof column === "string")) {
      throw new TypeError("a result set needs its column names as an array of strings");
    }
    return { columns: [...columns], rowCount: count(shape.rowCount, "rowCount") };
  });
}

function diffReadings(
  previous: Map<number, { readonly records: number; readonly bytes: number }>,
  after: Map<number, { readonly records: number; readonly bytes: number }>,
): { readonly records: Record<number, number>; readonly bytes: Record<number, number> } {
  const records: Record<number, number> = {};
  const bytes: Record<number, number> = {};
  const ids = [...new Set([...previous.keys(), ...after.keys()])].sort((a, b) => a - b);
  for (const id of ids) {
    if (id === TEMPDB) {
      continue;
    }
    const before = previous.get(id) ?? { records: 0, bytes: 0 };
    const now = after.get(id) ?? { records: 0, bytes: 0 };
    const delta = now.records - before.records;
    if (delta < 0) {
      throw new RangeError("a log record count went down between two readings");
    }
    if (delta === 0) {
      continue;
    }
    records[id] = delta;
    bytes[id] = now.bytes - before.bytes;
  }
  return { records, bytes };
}

export function buildSignature(
  input: { readonly baseline?: unknown; readonly batches?: unknown } = {},
): ScriptSignature {
  const { baseline, batches } = input;
  if (baseline === undefined) {
    throw new TypeError("buildSignature needs the baseline reading taken right after BEGIN TRAN");
  }
  if (!Array.isArray(batches)) {
    throw new TypeError("buildSignature needs batches as an array");
  }
  let previous = readReading(baseline);
  return {
    batches: batches.map((rawBatch) => {
      const batch = (rawBatch ?? {}) as BatchObservationInput;
      if (typeof batch.completed !== "boolean") {
        throw new TypeError("each batch needs completed as a boolean");
      }
      const after = readReading(batch.after);
      const { records, bytes } = diffReadings(previous, after);
      previous = after;
      return {
        completed: batch.completed,
        records,
        bytes,
        resultSets: readShapes(batch.resultSets),
      };
    }),
  };
}

const sameShapes = (a: readonly ResultSetShape[], b: readonly ResultSetShape[]): boolean =>
  a.length === b.length &&
  a.every(
    (set, i) =>
      set.rowCount === b[i]?.rowCount &&
      set.columns.length === b[i]?.columns.length &&
      set.columns.every((column, j) => column === b[i]?.columns[j]),
  );

function compareBatchRecords(
  batch: number,
  a: BatchSignature,
  b: BatchSignature,
  differences: SignatureDifference[],
  advisory: AdvisoryByteDifference[],
): void {
  const ids = [...new Set([...Object.keys(a.records), ...Object.keys(b.records)])].sort(
    (x, y) => Number(x) - Number(y),
  );
  for (const rawId of ids) {
    const id = Number(rawId);
    const dryRecords = a.records[id] ?? 0;
    const commitRecords = b.records[id] ?? 0;
    if (dryRecords !== commitRecords) {
      differences.push({
        batch,
        kind: "records",
        databaseId: id,
        dry: dryRecords,
        commit: commitRecords,
      });
    } else if (a.bytes[id] !== b.bytes[id]) {
      advisory.push({ batch, databaseId: id, dry: a.bytes[id], commit: b.bytes[id] });
    }
  }
}

export function compareSignatures(
  dry: ScriptSignature,
  commit: ScriptSignature,
): SignatureComparison {
  const differences: SignatureDifference[] = [];
  const advisory: AdvisoryByteDifference[] = [];
  const shared = Math.min(dry.batches.length, commit.batches.length);
  for (let i = 0; i < shared; i += 1) {
    const batch = i + 1;
    const a = dry.batches[i];
    const b = commit.batches[i];
    if (a === undefined || b === undefined) {
      continue;
    }
    if (!a.completed || !b.completed) {
      differences.push({ batch, kind: "incomplete", dry: a.completed, commit: b.completed });
    }
    compareBatchRecords(batch, a, b, differences, advisory);
    if (!sameShapes(a.resultSets, b.resultSets)) {
      differences.push({ batch, kind: "result-sets", dry: a.resultSets, commit: b.resultSets });
    }
  }
  if (dry.batches.length !== commit.batches.length) {
    differences.push({
      batch: shared + 1,
      kind: "batch-count",
      dry: dry.batches.length,
      commit: commit.batches.length,
    });
  }
  return differences.length === 0
    ? { match: true, advisory }
    : { match: false, differences, dry, commit, advisory };
}
