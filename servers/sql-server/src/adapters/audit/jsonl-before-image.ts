import { join } from "node:path";

import { BEFORE_IMAGE_RETENTION_DAYS } from "../../kernel/config/defaults.ts";
import { redactBeforeImageRows } from "../../kernel/policy/redactor.ts";
import {
  AuditUnavailableError,
  type BeforeImageRecordInput,
  beforeImageRecord,
} from "../../kernel/ports/audit-record.ts";
import { assertNotLink, ownedPrivately } from "../../kernel/session/path-guard.ts";
import { type AuditStorage, BEFORE_IMAGES_DIR, CREATE_EXCLUSIVE_FLAGS } from "./jsonl-storage.ts";

const BEFORE_IMAGE_FILE = /^before-(\d{4})-(\d{2})-(\d{2})-[A-Za-z0-9_-]+\.json$/u;
const MS_PER_DAY = 86_400_000;

export type RetentionDaysOption = number | (() => number | undefined);

export interface BeforeImageWriteResult {
  readonly file: string;
  readonly rowCount: number;
}

export interface PruneBeforeImagesOptions {
  readonly daily?: boolean;
}

export interface PruneBeforeImagesResult {
  readonly removed: number;
}

export interface BeforeImageStoreOptions {
  readonly storage: AuditStorage;
  readonly pid: number;
  readonly now: () => number;
  readonly retentionDays: RetentionDaysOption;
  readonly redact: (text: string) => string;
}

export interface BeforeImageStore {
  beforeImage(record: BeforeImageRecordInput): Promise<BeforeImageWriteResult>;
  pruneBeforeImages(options?: PruneBeforeImagesOptions): Promise<PruneBeforeImagesResult>;
}

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error !== null
    ? (error as { readonly code?: unknown }).code
    : undefined;

function beforeImageDayEnd(name: string): number | undefined {
  const match = BEFORE_IMAGE_FILE.exec(name);
  if (match === null) {
    return undefined;
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1);
}

export function createBeforeImageStore({
  storage,
  pid,
  now,
  retentionDays,
  redact,
}: BeforeImageStoreOptions): BeforeImageStore {
  const { dir, imagesDir, fs } = storage;
  let lastPrunedDay: string | undefined;

  async function listBeforeImageFiles(): Promise<string[] | undefined> {
    let dirStats: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      dirStats = await fs.lstat(imagesDir);
    } catch (error: unknown) {
      if (errorCode(error) === "ENOENT") {
        return undefined;
      }
      throw new AuditUnavailableError("read failed", dir, { cause: error });
    }
    if (dirStats.isSymbolicLink() || !dirStats.isDirectory() || !ownedPrivately(dirStats)) {
      throw new AuditUnavailableError("protect failed", dir);
    }
    return fs.readdir(imagesDir).catch((error: unknown) => {
      throw new AuditUnavailableError("read failed", dir, { cause: error });
    });
  }

  async function pruneBeforeImageFile(name: string, cutoff: number): Promise<boolean> {
    const dayEnd = beforeImageDayEnd(name);
    if (dayEnd === undefined || dayEnd > cutoff) {
      return false;
    }
    const full = join(imagesDir, name);
    const stats = await fs
      .lstat(full)
      .catch((error: unknown) =>
        errorCode(error) === "ENOENT" ? undefined : Promise.reject(error),
      );
    if (stats === undefined || stats.isSymbolicLink() || !stats.isFile()) {
      return false;
    }
    await fs.unlink(full).catch((error: unknown) => {
      if (errorCode(error) !== "ENOENT") {
        throw error;
      }
    });
    return true;
  }

  return {
    async beforeImage(record: BeforeImageRecordInput): Promise<BeforeImageWriteResult> {
      const fields = beforeImageRecord(record);
      await storage.assertUsable();
      await storage.ownPrivateDir(imagesDir);
      const time = new Date(now()).toISOString();
      const day = time.slice(0, 10);
      const fileName = `before-${day}-${fields.pendingId}.json`;
      const file = join(imagesDir, fileName);
      await assertNotLink(fs, file).catch(storage.refuseAs("write failed"));
      const rows = redactBeforeImageRows(fields.columns, fields.rows, redact);
      const payload = `${JSON.stringify({
        schemaVersion: 1,
        pendingId: fields.pendingId,
        callId: fields.callId,
        time,
        pid,
        environment: fields.environment,
        database: fields.database,
        statementKind: fields.statementKind,
        columns: [...fields.columns],
        rows,
        rowCount: rows.length,
        ...(fields.actions === undefined ? {} : { actions: [...fields.actions] }),
      })}\n`;
      await storage.writeDurably(file, CREATE_EXCLUSIVE_FLAGS, {
        protect: storage.protectFile,
        textFor: () => payload,
        unlinkOnFailure: true,
      });
      return { file: `${BEFORE_IMAGES_DIR}/${fileName}`, rowCount: rows.length };
    },

    async pruneBeforeImages({
      daily = false,
    }: PruneBeforeImagesOptions = {}): Promise<PruneBeforeImagesResult> {
      const day = new Date(now()).toISOString().slice(0, 10);
      if (daily && lastPrunedDay === day) {
        return { removed: 0 };
      }
      const days =
        (typeof retentionDays === "function" ? retentionDays() : retentionDays) ??
        BEFORE_IMAGE_RETENTION_DAYS;
      const names = await listBeforeImageFiles();
      if (names === undefined) {
        lastPrunedDay = day;
        return { removed: 0 };
      }
      const cutoff = now() - days * MS_PER_DAY;
      let removed = 0;
      for (const name of names) {
        if (await pruneBeforeImageFile(name, cutoff)) {
          removed += 1;
        }
      }
      lastPrunedDay = day;
      return { removed };
    },
  };
}
