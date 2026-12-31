import { createHash, randomBytes } from "node:crypto";
import nodeFs from "node:fs/promises";
import path from "node:path";

const RECORD_VERSION = 1;
const RENAME_RACE = new Set(["EPERM", "EBUSY"]);

interface SecretCacheAcl {
  protectDirectory(dir: string): Promise<void>;
  protectFile(file: string): Promise<void>;
  verify(target: string): Promise<boolean>;
}

interface SecretCacheStats {
  readonly mode: number;
  readonly uid: number;
  isDirectory(): boolean;
  isFile(): boolean;
}

interface SecretCacheFs {
  mkdir(
    path: string,
    options: { readonly recursive: boolean; readonly mode: number },
  ): Promise<unknown>;
  lstat(path: string): Promise<SecretCacheStats>;
  stat(path: string): Promise<SecretCacheStats>;
  chmod(path: string, mode: number): Promise<void>;
  readFile(path: string, encoding: "utf8"): Promise<string>;
  rm(path: string, options: { readonly force: boolean }): Promise<void>;
  writeFile(
    path: string,
    data: string,
    options: { readonly flag: string; readonly mode: number },
  ): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
}

export interface SecretCacheOptions {
  readonly dir?: string;
  readonly platform?: NodeJS.Platform | string;
  readonly acl?: SecretCacheAcl | undefined;
  readonly fs?: SecretCacheFs;
  readonly maxAgeMs?: number | undefined;
  readonly now?: () => number;
  readonly uid?: number | undefined;
}

type SecretCacheReadResult =
  { readonly hit: true; readonly value: string } | { readonly hit: false; readonly reason: string };

export interface SecretCache {
  read(key: string): Promise<SecretCacheReadResult>;
  remove(key: string): Promise<void>;
  write(key: string, value: string): Promise<void>;
}

interface CacheRecord {
  readonly v: number;
  readonly value: string;
  readonly writtenAt: number;
}

const fileNameOf = (key: string): string => createHash("sha256").update(key, "utf8").digest("hex");

const errorCode = (error: unknown): string | undefined => {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const code = (error as { readonly code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
};

const isRecord = (record: unknown): record is CacheRecord =>
  typeof record === "object" &&
  record !== null &&
  !Array.isArray(record) &&
  (record as { readonly v?: unknown }).v === RECORD_VERSION &&
  typeof (record as { readonly value?: unknown }).value === "string" &&
  (record as { readonly value: string }).value !== "" &&
  Number.isFinite((record as { readonly writtenAt?: unknown }).writtenAt);

export function createSecretCache({
  dir,
  platform = process.platform,
  acl,
  fs = nodeFs,
  maxAgeMs,
  now = Date.now,
  uid = process.getuid?.(),
}: SecretCacheOptions = {}): SecretCache {
  if (typeof dir !== "string" || !path.isAbsolute(dir)) {
    throw new TypeError("createSecretCache needs dir, an absolute directory");
  }
  if (maxAgeMs !== undefined && !(typeof maxAgeMs === "number" && maxAgeMs > 0)) {
    throw new TypeError("createSecretCache needs maxAgeMs, when set, to be a positive number");
  }
  const windows = platform === "win32";
  if (
    windows &&
    (typeof acl?.protectDirectory !== "function" ||
      typeof acl.protectFile !== "function" ||
      typeof acl.verify !== "function")
  ) {
    throw new TypeError("createSecretCache needs acl on Windows");
  }

  let directoryReady: Promise<void> | undefined;
  let directoryVerified = false;

  function ensureDirectory(): Promise<void> {
    directoryReady ??= (async () => {
      await fs.mkdir(dir as string, { recursive: true, mode: 0o700 });
      if (windows) {
        return acl?.protectDirectory(dir as string);
      }
      const stat = await fs.lstat(dir as string);
      if (!stat.isDirectory() || stat.uid !== uid) {
        throw new Error("the cache directory is owned by another user, or is not a directory");
      }
      if ((stat.mode & 0o077) !== 0) {
        await fs.chmod(dir as string, 0o700);
      }
    })().catch((error: unknown) => {
      directoryReady = undefined;
      throw error;
    });
    return directoryReady;
  }

  async function windowsProtectionRefusal(target: string): Promise<string | undefined> {
    const windowsAcl = acl as SecretCacheAcl;
    if (!directoryVerified) {
      if (!(await windowsAcl.verify(dir as string))) {
        return "acl-refused";
      }
      directoryVerified = true;
    }
    return (await windowsAcl.verify(target)) ? undefined : "acl-refused";
  }

  async function posixProtectionRefusal(target: string): Promise<string | undefined> {
    for (const stat of [await fs.stat(dir as string), await fs.lstat(target)]) {
      if ((stat.mode & 0o077) !== 0) {
        return "mode-refused";
      }
      if (stat.uid !== uid) {
        return "owner-refused";
      }
    }
    return undefined;
  }

  function protectionRefusal(target: string): Promise<string | undefined> {
    return windows ? windowsProtectionRefusal(target) : posixProtectionRefusal(target);
  }

  async function targetFileRefusal(target: string): Promise<string | undefined> {
    try {
      const stat = await fs.lstat(target);
      return stat.isFile() ? undefined : "unreadable";
    } catch (error: unknown) {
      return errorCode(error) === "ENOENT" ? "absent" : "unreadable";
    }
  }

  function parseCacheRecord(text: string): SecretCacheReadResult {
    let record: unknown;
    try {
      record = JSON.parse(text);
    } catch {
      return { hit: false, reason: "torn" };
    }
    if (!isRecord(record)) {
      return { hit: false, reason: "torn" };
    }
    if (maxAgeMs !== undefined && now() - record.writtenAt > maxAgeMs) {
      return { hit: false, reason: "expired" };
    }
    return { hit: true, value: record.value };
  }

  return {
    async read(key: string): Promise<SecretCacheReadResult> {
      const target = path.join(dir, fileNameOf(key));
      const missing = await targetFileRefusal(target);
      if (missing !== undefined) {
        return { hit: false, reason: missing };
      }
      let text: string;
      try {
        const refusal = await protectionRefusal(target);
        if (refusal !== undefined) {
          return { hit: false, reason: refusal };
        }
        text = await fs.readFile(target, "utf8");
      } catch {
        return { hit: false, reason: "unreadable" };
      }
      return parseCacheRecord(text);
    },

    async remove(key: string): Promise<void> {
      await fs.rm(path.join(dir, fileNameOf(key)), { force: true });
    },

    async write(key: string, value: string): Promise<void> {
      await ensureDirectory();
      const name = fileNameOf(key);
      const target = path.join(dir, name);
      const temp = path.join(dir, `${name}.${randomBytes(8).toString("hex")}.tmp`);
      let renaming = false;
      try {
        await fs.writeFile(temp, JSON.stringify({ v: RECORD_VERSION, value, writtenAt: now() }), {
          flag: "wx",
          mode: 0o600,
        });
        if (windows) {
          await acl?.protectFile(temp);
        }
        renaming = true;
        await fs.rename(temp, target);
      } catch (error: unknown) {
        await fs.rm(temp, { force: true }).catch(() => {});
        const code = errorCode(error);
        if (renaming && windows && code !== undefined && RENAME_RACE.has(code)) {
          return;
        }
        throw error;
      }
    },
  };
}
