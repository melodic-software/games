import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { constants } from "node:http2";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_ETAG_CACHE_MAX_ENTRIES = 512;
export const DEFAULT_ETAG_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const CACHE_ENTRY_FILE_PATTERN = /^[0-9a-f]{64}\.json$/;

export interface EtagCacheEntry {
  readonly etag: string;
  readonly body: string;
  readonly storedAtMs: number;
}

export interface EtagCachePort {
  get(key: string): Promise<EtagCacheEntry | undefined>;
  set(key: string, entry: EtagCacheEntry): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface DiskEtagCacheOptions {
  readonly cacheDir?: string | undefined;
  readonly maxEntries?: number | undefined;
  readonly maxEntryBytes?: number | undefined;
}

export type HeaderSource = ReadonlyMap<string, string> | Readonly<Record<string, string>>;

interface BaseConditionalResolution {
  readonly status: number;
  readonly body: string;
  readonly etag?: string | undefined;
}

export type ConditionalResolution =
  | (BaseConditionalResolution & {
      readonly outcome: "not-modified";
      readonly etag: string;
      readonly fromCache: true;
      readonly cacheEntry: EtagCacheEntry;
    })
  | (BaseConditionalResolution & {
      readonly outcome: "not-modified-miss" | "passthrough";
      readonly fromCache: false;
    })
  | (BaseConditionalResolution & {
      readonly outcome: "ok";
      readonly fromCache: false;
      readonly cacheEntry?: EtagCacheEntry | undefined;
    });

export function etagCacheFileName(key: string): string {
  return `${createHash("sha256").update(key).digest("hex")}.json`;
}

export function resolveDefaultCachePath(...segments: readonly string[]): string {
  const xdg = process.env.XDG_CACHE_HOME?.trim();
  return join(xdg || join(homedir(), ".cache"), "melodic-software", "github-cli", ...segments);
}

export async function writeAtomicFile0600(filePath: string, content: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(tempPath, content, { encoding: "utf8", mode: 0o600 });
    await chmod(tempPath, 0o600);
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export function readHeaderValue(headers: HeaderSource, targetName: string): string | undefined {
  const lower = targetName.toLowerCase();
  const entries = headers instanceof Map ? headers.entries() : Object.entries(headers);
  for (const [name, value] of entries) {
    if (name.toLowerCase() === lower) {
      return value;
    }
  }
  return undefined;
}

function sanitizeEtag(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed && !/[\r\n]/.test(trimmed) ? trimmed : undefined;
}

export function buildConditionalHeaders(
  cached: Pick<EtagCacheEntry, "etag"> | undefined,
): Readonly<Record<string, string>> {
  const etag = sanitizeEtag(cached?.etag);
  return etag === undefined ? {} : { "If-None-Match": etag };
}

export function resolveConditionalResponse(
  status: number,
  headers: HeaderSource,
  body: string,
  cached: EtagCacheEntry | undefined,
  nowMs = Date.now(),
): ConditionalResolution {
  const responseEtag = sanitizeEtag(readHeaderValue(headers, "etag"));
  const etagField = responseEtag === undefined ? {} : { etag: responseEtag };
  if (status === constants.HTTP_STATUS_NOT_MODIFIED) {
    if (cached === undefined) {
      return { outcome: "not-modified-miss", status, body: "", ...etagField, fromCache: false };
    }
    const etag = responseEtag ?? cached.etag;
    return {
      outcome: "not-modified",
      status,
      body: cached.body,
      etag,
      fromCache: true,
      cacheEntry: { etag, body: cached.body, storedAtMs: nowMs },
    };
  }
  if (status === constants.HTTP_STATUS_OK) {
    return {
      outcome: "ok",
      status,
      body,
      ...etagField,
      fromCache: false,
      ...(responseEtag === undefined
        ? {}
        : { cacheEntry: { etag: responseEtag, body, storedAtMs: nowMs } }),
    };
  }
  return { outcome: "passthrough", status, body, ...etagField, fromCache: false };
}

export function parseJsonRecord(raw: string): Record<string, unknown> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  return parsed as Record<string, unknown>;
}

function parseEntry(raw: string): EtagCacheEntry | undefined {
  const obj = parseJsonRecord(raw);
  const etag = typeof obj?.etag === "string" ? sanitizeEtag(obj.etag) : undefined;
  const valid =
    etag !== undefined &&
    typeof obj?.body === "string" &&
    typeof obj.storedAtMs === "number" &&
    Number.isFinite(obj.storedAtMs);
  return valid
    ? { etag, body: obj.body as string, storedAtMs: obj.storedAtMs as number }
    : undefined;
}

function assertPositiveIntOption(value: number, label: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer.`);
  }
  return value;
}

async function evictOldestEntries(
  cacheDir: string,
  maxEntries: number,
  keepFileName: string,
): Promise<void> {
  const names = (await readdir(cacheDir)).filter((name) => CACHE_ENTRY_FILE_PATTERN.test(name));
  if (names.length <= maxEntries) {
    return;
  }
  const stamped = await Promise.all(
    names
      .filter((name) => name !== keepFileName)
      .map(async (name) => {
        const fullPath = join(cacheDir, name);
        try {
          return { fullPath, mtimeMs: (await stat(fullPath)).mtimeMs };
        } catch {
          return undefined;
        }
      }),
  );
  const oldest = stamped
    .filter((item): item is { fullPath: string; mtimeMs: number } => item !== undefined)
    .sort((a, b) => a.mtimeMs - b.mtimeMs);
  const kept = names.includes(keepFileName) ? 1 : 0;
  const excess = oldest.length + kept - maxEntries;
  if (excess <= 0) {
    return;
  }
  for (const item of oldest.slice(0, excess)) {
    await rm(item.fullPath, { force: true }).catch(() => undefined);
  }
}

export function createDiskEtagCache(options: DiskEtagCacheOptions = {}): EtagCachePort {
  const cacheDir = options.cacheDir ?? resolveDefaultCachePath("etag-cache");
  const {
    maxEntries = DEFAULT_ETAG_CACHE_MAX_ENTRIES,
    maxEntryBytes = DEFAULT_ETAG_CACHE_MAX_ENTRY_BYTES,
  } = options;
  assertPositiveIntOption(maxEntries, "maxEntries");
  assertPositiveIntOption(maxEntryBytes, "maxEntryBytes");

  return {
    async get(key) {
      const filePath = join(cacheDir, etagCacheFileName(key));
      let raw: string;
      try {
        raw = await readFile(filePath, "utf8");
      } catch {
        return undefined;
      }
      const entry = Buffer.byteLength(raw, "utf8") <= maxEntryBytes ? parseEntry(raw) : undefined;
      if (entry === undefined) {
        await rm(filePath, { force: true }).catch(() => undefined);
      }
      return entry;
    },

    async set(key, entry) {
      const etag = sanitizeEtag(entry.etag);
      if (etag === undefined || !Number.isFinite(entry.storedAtMs)) {
        return;
      }
      const fileName = etagCacheFileName(key);
      const filePath = join(cacheDir, fileName);
      const serialized = JSON.stringify({ etag, body: entry.body, storedAtMs: entry.storedAtMs });
      if (Buffer.byteLength(serialized, "utf8") > maxEntryBytes) {
        await rm(filePath, { force: true }).catch(() => undefined);
        return;
      }
      await writeAtomicFile0600(filePath, serialized)
        .then(() => evictOldestEntries(cacheDir, maxEntries, fileName))
        .catch(() => undefined);
    },

    async delete(key) {
      await rm(join(cacheDir, etagCacheFileName(key)), { force: true }).catch(() => undefined);
    },
  };
}
