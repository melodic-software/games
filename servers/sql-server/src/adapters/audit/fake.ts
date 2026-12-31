import { redactBeforeImageRows } from "../../kernel/policy/redactor.ts";
import {
  AuditUnavailableError,
  type BeforeImageRecordInput,
  beforeImageRecord,
  type OutcomeRecordInput,
  type PendingRecordInput,
  type TextDroppedRecordInput,
} from "../../kernel/ports/audit-record.ts";

export interface FakeAuditSinkOptions {
  readonly pendingFault?: "write" | "fsync" | undefined;
  readonly outcomeFault?: boolean;
  readonly beforeImages?: boolean;
  readonly beforeImageFault?: boolean;
  readonly redact?: (text: string) => string;
}

interface FakeAuditUnresolved {
  readonly records: { readonly environment: string; readonly id: string; readonly time: string }[];
  readonly corruptLines: number;
}

export interface FakeAuditSink {
  readonly events: Record<string, unknown>[];
  pending(record: PendingRecordInput): Promise<{ readonly id: string }>;
  outcome(record: OutcomeRecordInput): Promise<void>;
  textDropped(record: TextDroppedRecordInput): Promise<void>;
  unresolved(): Promise<FakeAuditUnresolved>;
  beforeImage?: (
    record: BeforeImageRecordInput,
  ) => Promise<{ readonly file: string; readonly rowCount: number }>;
  pruneBeforeImages?: () => Promise<{ readonly removed: number }>;
}

export function createFakeAuditSink({
  pendingFault,
  outcomeFault = false,
  beforeImages = false,
  beforeImageFault = false,
  redact = (text: string): string => text,
}: FakeAuditSinkOptions = {}): FakeAuditSink {
  const events: Record<string, unknown>[] = [];
  let sequence = 0;
  const sink: FakeAuditSink = {
    events,
    async pending(record: PendingRecordInput): Promise<{ readonly id: string }> {
      if (pendingFault === "write") {
        throw new AuditUnavailableError("write failed", "fake");
      }
      sequence += 1;
      const id = `pending-${sequence}`;
      events.push({ type: "pending", id, ...record });
      if (pendingFault === "fsync") {
        throw new AuditUnavailableError("fsync failed", "fake", { pendingId: id });
      }
      return { id };
    },
    async outcome(record: OutcomeRecordInput): Promise<void> {
      if (outcomeFault) {
        throw new AuditUnavailableError("write failed", "fake");
      }
      events.push({ type: "outcome", ...record });
    },
    async textDropped(record: TextDroppedRecordInput): Promise<void> {
      events.push({ type: "text-dropped", ...record });
    },
    async unresolved(): Promise<FakeAuditUnresolved> {
      const closed = new Set(
        events
          .filter((event) => event.type === "outcome")
          .map((event) => event.pendingId as string),
      );
      const records = events
        .filter((event) => event.type === "pending" && !closed.has(event.id as string))
        .map((event) => ({
          environment: event.environment as string,
          id: event.id as string,
          time: "1970-01-01T00:00:00.000Z",
        }));
      return { records, corruptLines: 0 };
    },
  };
  if (beforeImages || beforeImageFault) {
    sink.beforeImage = async (
      record: BeforeImageRecordInput,
    ): Promise<{ readonly file: string; readonly rowCount: number }> => {
      const fields = beforeImageRecord(record);
      if (beforeImageFault) {
        throw new AuditUnavailableError("write failed", "fake");
      }
      const rows = redactBeforeImageRows(fields.columns, fields.rows, redact);
      const file = `before-images/before-1970-01-01-${fields.pendingId}.json`;
      events.push({ type: "before-image", file, ...fields, rows, rowCount: rows.length });
      return { file, rowCount: rows.length };
    };
    sink.pruneBeforeImages = async (): Promise<{ readonly removed: number }> => ({ removed: 0 });
  }
  return sink;
}
