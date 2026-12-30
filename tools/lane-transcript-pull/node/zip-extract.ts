import { crc32, inflateRawSync } from "node:zlib";

import { validateArchiveEntryPath } from "../core/artifact-model.ts";

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;
const REGULAR_FILE_MODE = 0o100000;
const MODE_MASK = 0o170000;
const MAX_COMMENT = 65_535;
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export class ZipExtractError extends Error {}

interface CdRecord {
  readonly method: number;
  readonly expectedCrc: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly externalAttr: number;
  readonly localOffset: number;
  readonly rawName: Uint8Array;
  readonly nextCursor: number;
}

interface ZipEntrySlice {
  readonly zip: Uint8Array;
  readonly view: DataView;
  readonly record: CdRecord;
  readonly remainingBudget: number;
}

function locateEocd(view: DataView, totalLength: number): number {
  const minOffset = Math.max(0, totalLength - 22 - MAX_COMMENT);
  for (let pos = totalLength - 22; pos >= minOffset; pos -= 1) {
    if (view.getUint32(pos, true) === EOCD_SIG) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === totalLength) {
        return pos;
      }
    }
  }
  throw new ZipExtractError("invalid zip archive: end-of-central-directory signature not found");
}

function readCdRecord(zip: Uint8Array, view: DataView, cursor: number, cdEnd: number): CdRecord {
  if (cursor + 46 > cdEnd || view.getUint32(cursor, true) !== CD_SIG) {
    throw new ZipExtractError("invalid zip archive: corrupt central directory entry");
  }
  const nameLen = view.getUint16(cursor + 28, true);
  const extraLen = view.getUint16(cursor + 30, true);
  const commentLen = view.getUint16(cursor + 32, true);
  const nextCursor = cursor + 46 + nameLen + extraLen + commentLen;
  if (nextCursor > cdEnd) {
    throw new ZipExtractError("invalid zip archive: central directory entry exceeds bounds");
  }
  return {
    method: view.getUint16(cursor + 10, true),
    expectedCrc: view.getUint32(cursor + 16, true),
    compressedSize: view.getUint32(cursor + 20, true),
    uncompressedSize: view.getUint32(cursor + 24, true),
    externalAttr: view.getUint32(cursor + 38, true),
    localOffset: view.getUint32(cursor + 42, true),
    rawName: zip.subarray(cursor + 46, cursor + 46 + nameLen),
    nextCursor,
  };
}

function inflateBounded(slice: Uint8Array, remainingBudget: number): Uint8Array {
  try {
    const inflated = inflateRawSync(slice, { maxOutputLength: Math.max(1, remainingBudget) });
    if (inflated.byteLength > remainingBudget) {
      throw new ZipExtractError("zip archive entry exceeds maxArchiveBytes");
    }
    return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
  } catch (error) {
    if (error instanceof ZipExtractError) {
      throw error;
    }
    throw new ZipExtractError(
      `invalid zip archive: deflate failed (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

function decodeEntryBytes(entry: ZipEntrySlice): Uint8Array {
  const { zip, view, record, remainingBudget } = entry;
  const { localOffset, method, compressedSize, uncompressedSize, expectedCrc } = record;
  if (localOffset + 30 > zip.byteLength || view.getUint32(localOffset, true) !== LFH_SIG) {
    throw new ZipExtractError("invalid zip archive: corrupt local file header");
  }
  const localNameLen = view.getUint16(localOffset + 26, true);
  const localExtraLen = view.getUint16(localOffset + 28, true);
  const start = localOffset + 30 + localNameLen + localExtraLen;
  const end = start + compressedSize;
  if (end > zip.byteLength) {
    throw new ZipExtractError("invalid zip archive: entry extends past end of archive");
  }
  const slice = zip.subarray(start, end);
  let out: Uint8Array;
  if (method === 0) {
    if (compressedSize !== uncompressedSize || uncompressedSize > remainingBudget) {
      throw new ZipExtractError(
        "invalid zip archive: stored entry size mismatch or budget exceeded",
      );
    }
    out = slice.slice();
  } else if (method === 8) {
    out = inflateBounded(slice, remainingBudget);
  } else {
    throw new ZipExtractError(`unsupported zip compression method ${method}`);
  }
  if (out.byteLength !== uncompressedSize) {
    throw new ZipExtractError("invalid zip archive: uncompressed size mismatch");
  }
  if (crc32(out) !== expectedCrc) {
    throw new ZipExtractError("invalid zip archive: CRC-32 checksum mismatch");
  }
  return out;
}

export function extractSafeZipEntries(
  zip: Uint8Array,
  maxArchiveBytes: number,
): ReadonlyMap<string, Uint8Array> {
  if (zip.byteLength < 22) {
    throw new ZipExtractError("invalid zip archive: buffer is too small");
  }
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = locateEocd(view, zip.byteLength);
  const entryCount = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const cdEnd = cdOffset + cdSize;
  if (cdEnd > eocd) {
    throw new ZipExtractError("invalid zip archive: central directory exceeds archive bounds");
  }

  const entries = new Map<string, Uint8Array>();
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < entryCount; i += 1) {
    const record = readCdRecord(zip, view, cursor, cdEnd);
    cursor = record.nextCursor;
    const fileType = (record.externalAttr >>> 16) & MODE_MASK;
    if (fileType !== 0 && fileType !== REGULAR_FILE_MODE) {
      throw new ZipExtractError("unsafe zip archive: non-regular file entries are rejected");
    }
    const check = validateArchiveEntryPath(UTF8_DECODER.decode(record.rawName));
    if (!check.ok) {
      throw new ZipExtractError(`unsafe zip entry: ${check.reason}`);
    }
    if (entries.has(check.entryName)) {
      throw new ZipExtractError(`unsafe zip archive: duplicate entry "${check.entryName}"`);
    }
    if (totalUncompressed + record.uncompressedSize > maxArchiveBytes) {
      throw new ZipExtractError(`zip archive exceeds maxArchiveBytes (${maxArchiveBytes})`);
    }
    const extracted = decodeEntryBytes({
      zip,
      view,
      record,
      remainingBudget: maxArchiveBytes - totalUncompressed,
    });
    totalUncompressed += extracted.byteLength;
    entries.set(check.entryName, extracted);
  }
  return entries;
}
