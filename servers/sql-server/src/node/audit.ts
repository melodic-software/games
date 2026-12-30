import { createHash, randomBytes, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import * as nodeFs from "node:fs/promises";
import { join } from "node:path";

import { isInsidePath } from "./config-file.ts";

const OWNER_FILE_MODE = 0o600;
const OWNER_DIR_MODE = 0o700;
const APPEND_FLAGS =
  constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);
const AUDIT_SUBDIR = "sql-server";
const NEWLINE = 0x0a;

export class AuditUnavailableError extends Error {
  readonly causeClass: string;
  readonly dir: string;

  constructor(causeClass: string, dir: string, cause?: unknown) {
    super(
      `audit directory ${dir} is unavailable (${causeClass})`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "AuditUnavailableError";
    this.causeClass = causeClass;
    this.dir = dir;
  }
}

interface PendingAuditRecord {
  readonly callId: string;
  readonly environment: string;
  readonly database: string;
  readonly statementKind: string;
  readonly statementText: string;
  readonly keepText: boolean;
  readonly expectedRows: number;
  readonly serverIdentity?:
    | {
        readonly serverName?: string | undefined;
        readonly engineEdition?: number | undefined;
      }
    | undefined;
}

interface OutcomeAuditRecord {
  readonly pendingId: string;
  readonly outcome: string;
  readonly actualRows?: number | undefined;
  readonly cancelled?: boolean | undefined;
}

export interface AuditSink {
  pending(record: PendingAuditRecord): Promise<{ readonly id: string }>;
  outcome(record: OutcomeAuditRecord): Promise<void>;
}

interface StatsRecord {
  readonly tool: string;
  readonly environment?: string | undefined;
  readonly outcome: string;
  readonly durationMs: number;
}

export interface StatsSink {
  record(fields: StatsRecord): void;
  close(): Promise<void>;
}

const ownedPrivately = (stats: Stats): boolean =>
  process.platform === "win32" || (stats.uid === process.getuid?.() && (stats.mode & 0o077) === 0);

async function assertOutsideRoots(dir: string, roots: readonly string[]): Promise<void> {
  const realDir = await nodeFs.realpath(dir);
  for (const root of roots) {
    const realRoot = await nodeFs.realpath(root);
    if (isInsidePath(realDir, realRoot)) {
      throw new AuditUnavailableError("inside project directory", dir);
    }
  }
}

async function ensurePrivateDir(dir: string, baseDir: string): Promise<void> {
  await nodeFs.mkdir(dir, { mode: OWNER_DIR_MODE }).catch((error: unknown) => {
    if (
      !(typeof error === "object" && error !== null && "code" in error && error.code === "EEXIST")
    ) {
      throw new AuditUnavailableError("mkdir failed", baseDir, error);
    }
  });
  const stats = await nodeFs.lstat(dir).catch((error: unknown) => {
    throw new AuditUnavailableError("lstat failed", baseDir, error);
  });
  if (stats.isSymbolicLink()) {
    throw new AuditUnavailableError("symbolic link", baseDir);
  }
  if (!stats.isDirectory() || !ownedPrivately(stats)) {
    throw new AuditUnavailableError("directory permissions are not owner-only", baseDir);
  }
}

async function assertNotSymlink(file: string, baseDir: string): Promise<void> {
  const stats = await nodeFs.lstat(file).catch((error: unknown) => {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw new AuditUnavailableError("lstat failed", baseDir, error);
  });
  if (stats?.isSymbolicLink()) {
    throw new AuditUnavailableError("symbolic link", baseDir);
  }
}

async function appendDurableLine(file: string, line: string, baseDir: string): Promise<void> {
  let handle: nodeFs.FileHandle | undefined;
  try {
    handle = await nodeFs.open(file, APPEND_FLAGS, OWNER_FILE_MODE);
    const stat = await handle.stat();
    if (!stat.isFile() || !ownedPrivately(stat)) {
      throw new AuditUnavailableError("audit file permissions are not owner-only", baseDir);
    }
    const { size } = stat;
    let prefix = "";
    if (size > 0) {
      const probe = Buffer.alloc(1);
      const { bytesRead } = await handle.read(probe, 0, 1, size - 1);
      if (bytesRead === 1 && probe[0] !== NEWLINE) {
        prefix = "\n";
      }
    }
    const payload = `${prefix}${line}\n`;
    const { bytesWritten } = await handle.write(payload);
    if (bytesWritten !== Buffer.byteLength(payload)) {
      throw new Error(`short write: ${bytesWritten}`);
    }
    await handle.sync();
    await handle.close();
  } catch (error) {
    await handle?.close().catch(() => undefined);
    if (error instanceof AuditUnavailableError) {
      throw error;
    }
    throw new AuditUnavailableError("write failed", baseDir, error);
  }
}

export function createJsonlAuditSink(options: {
  readonly dir: string;
  readonly pid?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly refuseInside?: readonly string[] | undefined;
  readonly redact?: ((text: string) => string) | undefined;
}): AuditSink {
  const pid = options.pid ?? process.pid;
  const now = options.now ?? Date.now;
  const refuseInside = options.refuseInside ?? [];
  const redact = options.redact ?? ((text: string) => text);
  const instance = `${pid}-${randomBytes(4).toString("hex")}`;
  const home = join(options.dir, AUDIT_SUBDIR);

  async function append(stamp: string, entry: Record<string, unknown>): Promise<void> {
    const baseStats = await nodeFs.stat(options.dir).catch((error: unknown) => {
      throw new AuditUnavailableError("missing directory", options.dir, error);
    });
    if (!baseStats.isDirectory()) {
      throw new AuditUnavailableError("missing directory", options.dir);
    }
    await assertOutsideRoots(options.dir, refuseInside).catch((error: unknown) => {
      if (error instanceof AuditUnavailableError) {
        throw error;
      }
      throw new AuditUnavailableError("unresolvable path", options.dir, error);
    });
    await ensurePrivateDir(home, options.dir);
    const file = join(home, `audit-${stamp.slice(0, 10)}-${instance}.jsonl`);
    await assertNotSymlink(file, options.dir);
    await appendDurableLine(file, JSON.stringify(entry), options.dir);
  }

  return {
    async pending(record) {
      const id = randomUUID();
      const time = new Date(now()).toISOString();
      const statementDigest = createHash("sha256").update(record.statementText).digest("hex");
      await append(time, {
        type: "pending",
        id,
        time,
        pid,
        callId: record.callId,
        environment: record.environment,
        database: record.database,
        statementKind: record.statementKind,
        statementDigest,
        expectedRows: record.expectedRows,
        ...(record.serverIdentity === undefined ? {} : { serverIdentity: record.serverIdentity }),
        ...(record.keepText ? { statementText: redact(record.statementText) } : {}),
      });
      return { id };
    },
    async outcome(record) {
      const time = new Date(now()).toISOString();
      await append(time, {
        type: "outcome",
        time,
        pid,
        pendingId: record.pendingId,
        outcome: record.outcome,
        ...(record.actualRows === undefined ? {} : { actualRows: record.actualRows }),
        ...(record.cancelled === undefined ? {} : { cancelled: record.cancelled }),
      });
    },
  };
}

export function createJsonlStatsSink(options: {
  readonly dir: string;
  readonly pid?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly refuseInside?: readonly string[] | undefined;
  readonly onError?: ((error: Error) => void) | undefined;
}): StatsSink {
  const pid = options.pid ?? process.pid;
  const now = options.now ?? Date.now;
  const refuseInside = options.refuseInside ?? [];
  const home = join(options.dir, AUDIT_SUBDIR);
  let queue: Promise<void> = Promise.resolve();

  return {
    record(fields) {
      const time = new Date(now()).toISOString();
      const file = join(home, `stats-${time.slice(0, 10)}-${pid}.jsonl`);
      const line = `${JSON.stringify({ time, pid, ...fields })}\n`;
      queue = queue
        .then(async () => {
          await assertOutsideRoots(options.dir, refuseInside);
          await ensurePrivateDir(home, options.dir);
          await assertNotSymlink(file, options.dir);
          await nodeFs.appendFile(file, line, {
            flag: APPEND_FLAGS,
            mode: OWNER_FILE_MODE,
          });
        })
        .catch((error: unknown) => {
          options.onError?.(
            error instanceof Error ? error : new Error(`stats write failed: ${String(error)}`),
          );
        });
    },
    close: () => queue,
  };
}
