import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

import { AuditUnavailableError } from "../../kernel/ports/audit-record.ts";
import {
  assertNotLink,
  assertOutsideRoots,
  ensurePrivateDir,
  type PathGuardFs,
  PathRefusal,
  type PathStats,
} from "../../kernel/session/path-guard.ts";

export const AUDIT_HOME = "sql-server";
export const BEFORE_IMAGES_DIR = "before-images";
const APPEND_FLAGS =
  constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);
export const CREATE_EXCLUSIVE_FLAGS =
  constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);

const NEWLINE = 0x0a;
const OWNER_ONLY = 0o600;

interface AuditStats extends PathStats {
  isFile(): boolean;
}

interface AuditFileHandle {
  stat(): Promise<{ readonly size: number }>;
  read(
    buffer: Buffer,
    offset: number,
    length: number,
    position: number,
  ): Promise<{ readonly bytesRead: number; readonly buffer: Buffer }>;
  write(text: string): Promise<{ readonly bytesWritten: number }>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface AuditFs extends PathGuardFs {
  stat(path: string): Promise<{ isDirectory(): boolean }>;
  lstat(path: string): Promise<AuditStats>;
  open(path: string, flags: number, mode: number): Promise<AuditFileHandle>;
  unlink(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  readFile(path: string, encoding: "utf8"): Promise<string>;
}

interface DurableWriteOptions {
  readonly protect?: ((file: string) => Promise<void>) | undefined;
  readonly textFor: (handle: AuditFileHandle) => Promise<string> | string;
  readonly pendingId?: string | undefined;
  readonly unlinkOnFailure?: boolean;
}

export interface AuditStorageOptions {
  readonly dir: string;
  readonly pid: number;
  readonly refuseInside: readonly string[];
  readonly fs: AuditFs;
  readonly protectDirectory?: ((dir: string) => Promise<void>) | undefined;
  readonly protectFile?: ((file: string) => Promise<void>) | undefined;
}

export interface AuditStorage {
  readonly dir: string;
  readonly home: string;
  readonly imagesDir: string;
  readonly fs: AuditFs;
  readonly protectFile?: ((file: string) => Promise<void>) | undefined;
  refuseAs(causeClass: string): (error: unknown) => never;
  assertUsable(): Promise<void>;
  ownPrivateDir(target: string): Promise<void>;
  writeDurably(file: string, flags: number, options: DurableWriteOptions): Promise<void>;
  append(stamp: string, entry: Record<string, unknown>, pendingId?: string): Promise<void>;
}

async function endsTorn(handle: AuditFileHandle): Promise<boolean> {
  const { size } = await handle.stat();
  if (size === 0) {
    return false;
  }
  const { bytesRead, buffer } = await handle.read(Buffer.alloc(1), 0, 1, size - 1);
  return bytesRead === 1 && buffer[0] !== NEWLINE;
}

export function createAuditStorage({
  dir,
  pid,
  refuseInside,
  fs,
  protectDirectory,
  protectFile,
}: AuditStorageOptions): AuditStorage {
  const instance = `${pid}-${Math.round(performance.timeOrigin)}-${randomBytes(4).toString("hex")}`;
  const home = join(dir, AUDIT_HOME);
  const imagesDir = join(home, BEFORE_IMAGES_DIR);
  const protectedFiles = new Set<string>();
  const protectedDirs = new Map<string, Promise<void>>();

  const refuseAs =
    (causeClass: string) =>
    (error: unknown): never => {
      if (error instanceof PathRefusal) {
        throw new AuditUnavailableError(error.causeClass, dir, { cause: error.cause });
      }
      throw new AuditUnavailableError(causeClass, dir, { cause: error });
    };

  async function ownPrivateDir(target: string): Promise<void> {
    const protectFailed = refuseAs("protect failed");
    const created = await ensurePrivateDir(fs, target).catch(protectFailed);
    if (protectDirectory === undefined) {
      return;
    }
    let pending = protectedDirs.get(target);
    if (created || pending === undefined) {
      pending = protectDirectory(target).catch((error: unknown) => {
        protectedDirs.delete(target);
        throw error;
      });
      protectedDirs.set(target, pending);
    }
    await pending.catch(protectFailed);
  }

  async function assertUsable(): Promise<void> {
    const stats = await fs.stat(dir).catch((error: unknown) => {
      throw new AuditUnavailableError("missing directory", dir, { cause: error });
    });
    if (!stats.isDirectory()) {
      throw new AuditUnavailableError("missing directory", dir);
    }
    await assertOutsideRoots(fs, dir, refuseInside).catch(refuseAs("unresolvable path"));
    await ownPrivateDir(home);
  }

  async function writeDurably(
    file: string,
    flags: number,
    { protect, textFor, pendingId, unlinkOnFailure = false }: DurableWriteOptions,
  ): Promise<void> {
    let handle: AuditFileHandle | undefined;
    let written = false;
    let causeClass = "write failed";
    try {
      handle = await fs.open(file, flags, OWNER_ONLY);
      causeClass = "protect failed";
      await protect?.(file);
      causeClass = "write failed";
      const text = await textFor(handle);
      const { bytesWritten } = await handle.write(text);
      if (bytesWritten !== Buffer.byteLength(text)) {
        throw new Error(`short write: ${bytesWritten} bytes`);
      }
      written = true;
      causeClass = "fsync failed";
      await handle.sync();
      causeClass = "write failed";
      await handle.close();
    } catch (error: unknown) {
      await handle?.close().catch(() => undefined);
      if (handle !== undefined && unlinkOnFailure) {
        await fs.unlink(file).catch(() => undefined);
      }
      throw new AuditUnavailableError(causeClass, dir, {
        cause: error,
        ...(written && pendingId !== undefined ? { pendingId } : {}),
      });
    }
  }

  async function protectOnce(file: string): Promise<void> {
    if (protectedFiles.has(file)) {
      return;
    }
    await protectFile?.(file);
    protectedFiles.add(file);
  }

  async function append(
    stamp: string,
    entry: Record<string, unknown>,
    pendingId?: string,
  ): Promise<void> {
    await assertUsable();
    const file = join(home, `audit-${stamp.slice(0, 10)}-${instance}.jsonl`);
    await assertNotLink(fs, file).catch(refuseAs("write failed"));
    await writeDurably(file, APPEND_FLAGS, {
      protect: protectOnce,
      textFor: async (handle) =>
        `${(await endsTorn(handle)) ? "\n" : ""}${JSON.stringify(entry)}\n`,
      pendingId,
    });
  }

  return {
    dir,
    home,
    imagesDir,
    fs,
    protectFile,
    refuseAs,
    assertUsable,
    ownPrivateDir,
    writeDurably,
    append,
  };
}
