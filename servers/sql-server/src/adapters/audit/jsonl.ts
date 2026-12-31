import { createHash, randomUUID } from "node:crypto";
import * as nodeFs from "node:fs/promises";

import { BEFORE_IMAGE_RETENTION_DAYS } from "../../kernel/config/defaults.ts";
import {
  type BeforeImageRecordInput,
  type OutcomeRecordInput,
  outcomeRecord,
  type PendingRecordInput,
  pendingRecord,
  statementShape,
  type TextDroppedRecordInput,
  textDroppedRecord,
} from "../../kernel/ports/audit-record.ts";
import {
  type BeforeImageWriteResult,
  createBeforeImageStore,
  type PruneBeforeImagesOptions,
  type PruneBeforeImagesResult,
  type RetentionDaysOption,
} from "./jsonl-before-image.ts";
import {
  AUDIT_HOME,
  type AuditFs,
  BEFORE_IMAGES_DIR,
  createAuditStorage,
} from "./jsonl-storage.ts";
import { scanUnresolved, type UnresolvedScanResult } from "./jsonl-unresolved.ts";

export { AUDIT_HOME, BEFORE_IMAGES_DIR };

export interface JsonlAuditSinkOptions {
  readonly dir: string;
  readonly pid: number;
  readonly now: () => number;
  readonly refuseInside?: readonly string[];
  readonly fs?: AuditFs;
  readonly protectDirectory?: ((dir: string) => Promise<void>) | undefined;
  readonly protectFile?: ((file: string) => Promise<void>) | undefined;
  readonly retentionDays?: RetentionDaysOption;
  readonly redact?: (text: string) => string;
}

export interface JsonlAuditSink {
  pending(record: PendingRecordInput): Promise<{ readonly id: string }>;
  outcome(record: OutcomeRecordInput): Promise<void>;
  textDropped(record: TextDroppedRecordInput): Promise<void>;
  beforeImage(record: BeforeImageRecordInput): Promise<BeforeImageWriteResult>;
  pruneBeforeImages(options?: PruneBeforeImagesOptions): Promise<PruneBeforeImagesResult>;
  unresolved(): Promise<UnresolvedScanResult>;
}

export function createJsonlAuditSink({
  dir,
  pid,
  now,
  refuseInside = [],
  fs = nodeFs as unknown as AuditFs,
  protectDirectory,
  protectFile,
  retentionDays = BEFORE_IMAGE_RETENTION_DAYS,
  redact = (text: string): string => text,
}: JsonlAuditSinkOptions): JsonlAuditSink {
  const storage = createAuditStorage({
    dir,
    pid,
    refuseInside,
    fs,
    protectDirectory,
    protectFile,
  });
  const beforeImages = createBeforeImageStore({
    storage,
    pid,
    now,
    retentionDays,
    redact,
  });

  return {
    async pending(record: PendingRecordInput): Promise<{ readonly id: string }> {
      const { statementText, keepText, ...fields } = pendingRecord(record);
      const id = randomUUID();
      const time = new Date(now()).toISOString();
      const statementDigest = createHash("sha256")
        .update(statementShape(statementText))
        .digest("hex");
      const entry = {
        type: "pending",
        id,
        time,
        pid,
        ...fields,
        statementDigest,
        ...(keepText ? { statementText } : {}),
      };
      await storage.append(time, entry, id);
      return { id };
    },

    async outcome(record: OutcomeRecordInput): Promise<void> {
      const fields = outcomeRecord(record);
      const time = new Date(now()).toISOString();
      await storage.append(time, { type: "outcome", time, pid, ...fields });
    },

    async textDropped(record: TextDroppedRecordInput): Promise<void> {
      const fields = textDroppedRecord(record);
      const time = new Date(now()).toISOString();
      await storage.append(time, { type: "text-dropped", time, pid, ...fields });
    },

    beforeImage: beforeImages.beforeImage,
    pruneBeforeImages: beforeImages.pruneBeforeImages,
    unresolved: (): Promise<UnresolvedScanResult> => scanUnresolved(fs, dir, storage.home),
  };
}
