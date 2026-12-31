import { OutcomeError } from "../../kernel/policy/outcomes.ts";
import type { SessionLease } from "../../kernel/session/session-lease.ts";
import { beforeSend } from "./runner-precheck.ts";
import {
  type AdvisoryByteDifference,
  type CounterRowInput,
  compareSignatures,
  type ResultSetShape,
  type ScriptSignature,
} from "./signature.ts";
import type { ScriptBatch } from "./statement.ts";

export interface ScriptRunLimits {
  readonly batchTimeoutMs: number;
  readonly totalMs: number;
  readonly lockTimeoutMs: number;
}

export type ScriptRunResult =
  | { readonly outcome: "rolled-back"; readonly signature: ScriptSignature }
  | {
      readonly outcome: "committed";
      readonly signature: ScriptSignature;
      readonly advisory: AdvisoryByteDifference[];
    };

export interface ProbeReading {
  trancount: number | undefined;
  readonly rows: CounterRowInput[];
}

export interface BatchObservation {
  readonly after: CounterRowInput[];
  readonly completed: boolean;
  readonly resultSets: ResultSetShape[];
}

const DMV_READING =
  "SELECT dt.database_id, dt.database_transaction_log_record_count, dt.database_transaction_log_bytes_used " +
  "FROM sys.dm_tran_session_transactions AS st JOIN sys.dm_tran_database_transactions AS dt ON dt.transaction_id = st.transaction_id " +
  "WHERE st.session_id = @@SPID;";

const probeBatch = (lockTimeoutMs: number): string =>
  `SET XACT_ABORT ON; SET IMPLICIT_TRANSACTIONS OFF; SET LOCK_TIMEOUT ${lockTimeoutMs};\nSELECT @@TRANCOUNT AS trancount;\n${DMV_READING}`;

const unknown = (message: string, cause?: unknown): OutcomeError => {
  const timedOut =
    typeof cause === "object" &&
    cause !== null &&
    Boolean((cause as { readonly timedOut?: unknown }).timedOut);
  return new OutcomeError(
    `${message}, so whether the script changed anything is not known; read the database before running it again`,
    { code: "unknown", sent: true, cause, timedOut },
  );
};

export function createProbe(
  lease: SessionLease,
  limits: ScriptRunLimits,
  remaining: () => number,
): () => Promise<ProbeReading> {
  return async () => {
    const reading: ProbeReading = { trancount: undefined, rows: [] };
    let set = 0;
    await lease.request(probeBatch(limits.lockTimeoutMs), {
      onColumns: () => {
        set += 1;
      },
      onRow: (values) => {
        if (set === 1) {
          reading.trancount = Number(values[0]);
        } else {
          reading.rows.push({ databaseId: values[0], records: values[1], bytes: values[2] });
        }
      },
      timeoutMs: Math.min(limits.batchTimeoutMs, Math.max(remaining(), 0)),
    });
    return reading;
  };
}

export interface ExecuteBatchesInput {
  readonly lease: SessionLease;
  readonly batches: readonly ScriptBatch[];
  readonly limits: ScriptRunLimits;
  readonly levels: number;
  readonly remaining: () => number;
  readonly probe: () => Promise<ProbeReading>;
  readonly baseline: ProbeReading;
  readonly state: { scriptSent: boolean };
}

export async function executeScriptBatches({
  lease,
  batches,
  limits,
  levels,
  remaining,
  probe,
  baseline,
  state,
}: ExecuteBatchesInput): Promise<BatchObservation[]> {
  const observed: BatchObservation[] = [];
  let last = baseline;
  for (const [index, { text }] of batches.entries()) {
    const left = remaining();
    if (left <= 0) {
      throw Object.assign(
        new Error(`the script ran past scripts.limits.totalMs before batch ${index + 1}`),
        { timedOut: true },
      );
    }
    const resultSets: { columns: string[]; rowCount: number }[] = [];
    state.scriptSent = true;
    await lease.request(text, {
      onColumns: (columns) => resultSets.push({ columns: [...columns], rowCount: 0 }),
      onRow: () => {
        const current = resultSets.at(-1);
        if (current !== undefined) {
          current.rowCount += 1;
        }
      },
      timeoutMs: Math.min(limits.batchTimeoutMs, left),
    });
    last = await probe();
    if (!(last.trancount !== undefined && last.trancount >= levels)) {
      throw new Error(
        `batch ${index + 1} left @@TRANCOUNT at ${last.trancount}, below the runner's ${levels} levels`,
      );
    }
    observed.push({ after: last.rows, completed: true, resultSets });
  }
  if (last.trancount !== levels) {
    throw new Error(
      `the script left @@TRANCOUNT at ${last.trancount}, not the runner's ${levels} levels`,
    );
  }
  return observed;
}

async function rollBackRunner(
  lease: SessionLease,
  probe: () => Promise<ProbeReading>,
  batchTimeoutMs: number,
): Promise<void> {
  await lease.request("IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;", { timeoutMs: batchTimeoutMs });
  const done = await probe();
  if (done.trancount !== 0) {
    throw new Error(`ROLLBACK left @@TRANCOUNT at ${done.trancount}`);
  }
}

export async function finalizeScriptRun({
  lease,
  probe,
  limits,
  levels,
  dry,
  signature,
}: {
  readonly lease: SessionLease;
  readonly probe: () => Promise<ProbeReading>;
  readonly limits: ScriptRunLimits;
  readonly levels: number;
  readonly dry: ScriptSignature | undefined;
  readonly signature: ScriptSignature;
}): Promise<ScriptRunResult> {
  if (dry === undefined) {
    await rollBackRunner(lease, probe, limits.batchTimeoutMs);
    return { outcome: "rolled-back", signature };
  }
  const verdict = compareSignatures(dry, signature);
  if (!verdict.match) {
    await rollBackRunner(lease, probe, limits.batchTimeoutMs);
    const both = JSON.stringify({ differences: verdict.differences, dry, commit: signature });
    throw new OutcomeError(
      `rolled back: the script's effect signature differs from its dry run's; run the dry run again. Signatures: ${both}`,
      { code: "rolled-back-signature-mismatch", sent: true },
    );
  }
  await lease.request(Array(levels).fill("COMMIT TRANSACTION;").join(" "), {
    timeoutMs: limits.batchTimeoutMs,
  });
  const committed = await probe();
  if (committed.trancount !== 0) {
    throw new Error(`COMMIT left @@TRANCOUNT at ${committed.trancount}`);
  }
  return { outcome: "committed", signature, advisory: verdict.advisory };
}

export function classifyScriptError(error: unknown, scriptSent: boolean): OutcomeError {
  if (
    error instanceof OutcomeError &&
    (error.code === "rolled-back-signature-mismatch" || error.code === "refused")
  ) {
    return error;
  }
  if (!scriptSent) {
    return beforeSend(error);
  }
  const shape =
    typeof error === "object" && error !== null
      ? (error as { readonly timedOut?: unknown; readonly message?: unknown })
      : {};
  const message = String(shape.message);
  const cause = shape.timedOut
    ? `a time limit ran out and the request was cancelled (${message})`
    : message;
  return unknown(`the script failed after a batch was sent: ${cause}`, error);
}
