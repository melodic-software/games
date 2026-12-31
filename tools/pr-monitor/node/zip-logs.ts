import { crc32, inflateRawSync } from "node:zlib";

import { validateLogEntryPath } from "../core/log-extractor.ts";

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const POSIX_TYPE_MASK = 0o170000;
const POSIX_REGULAR = 0o100000;
const EOCD_MIN_BYTES = 22;
const MAX_EOCD_COMMENT = 65_535;
const NAME_DECODER = new TextDecoder("utf-8", { fatal: true });
const LOG_TEXT_DECODER = new TextDecoder("utf-8");

export class ZipLogError extends Error {}

interface CentralEntry {
  readonly compression: number;
  readonly checksum: number;
  readonly packedSize: number;
  readonly rawSize: number;
  readonly modeBits: number;
  readonly headerOffset: number;
  readonly nameBytes: Uint8Array;
  readonly nextOffset: number;
}

function findEndDirectory(view: DataView, byteLength: number): number {
  const floor = Math.max(0, byteLength - EOCD_MIN_BYTES - MAX_EOCD_COMMENT);
  for (let offset = byteLength - EOCD_MIN_BYTES; offset >= floor; offset -= 1) {
    if (view.getUint32(offset, true) !== SIG_EOCD) {
      continue;
    }
    const commentLength = view.getUint16(offset + 20, true);
    if (offset + EOCD_MIN_BYTES + commentLength === byteLength) {
      return offset;
    }
  }
  throw new ZipLogError("malformed zip archive: end-of-central-directory record missing");
}

function parseCentralEntry(
  bytes: Uint8Array,
  view: DataView,
  offset: number,
  limit: number,
): CentralEntry {
  if (offset + 46 > limit || view.getUint32(offset, true) !== SIG_CENTRAL) {
    throw new ZipLogError("malformed zip archive: invalid central directory header");
  }
  const nameLen = view.getUint16(offset + 28, true);
  const extraLen = view.getUint16(offset + 30, true);
  const commentLen = view.getUint16(offset + 32, true);
  const nextOffset = offset + 46 + nameLen + extraLen + commentLen;
  if (nextOffset > limit) {
    throw new ZipLogError("malformed zip archive: central directory entry out of bounds");
  }
  return {
    compression: view.getUint16(offset + 10, true),
    checksum: view.getUint32(offset + 16, true),
    packedSize: view.getUint32(offset + 20, true),
    rawSize: view.getUint32(offset + 24, true),
    modeBits: (view.getUint32(offset + 38, true) >>> 16) & POSIX_TYPE_MASK,
    headerOffset: view.getUint32(offset + 42, true),
    nameBytes: bytes.subarray(offset + 46, offset + 46 + nameLen),
    nextOffset,
  };
}

function inflateWithBudget(payload: Uint8Array, budget: number): Uint8Array {
  try {
    const inflated = inflateRawSync(payload, { maxOutputLength: Math.max(1, budget) });
    if (inflated.byteLength > budget) {
      throw new ZipLogError("unsafe zip archive: inflated entry exceeds maxArchiveBytes");
    }
    return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
  } catch (error) {
    if (error instanceof ZipLogError) {
      throw error;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new ZipLogError(`unsafe zip archive: deflate extraction failed (${detail})`);
  }
}

function decompressEntry(entry: CentralEntry, payload: Uint8Array, budget: number): Uint8Array {
  if (entry.compression === 0) {
    if (entry.packedSize !== entry.rawSize || entry.rawSize > budget) {
      throw new ZipLogError("unsafe zip archive: stored entry size mismatch or over budget");
    }
    return payload.slice();
  }
  if (entry.compression === 8) {
    return inflateWithBudget(payload, budget);
  }
  throw new ZipLogError(`unsupported zip compression method ${entry.compression}`);
}

function unpackPayload(
  bytes: Uint8Array,
  view: DataView,
  entry: CentralEntry,
  budget: number,
): Uint8Array {
  const base = entry.headerOffset;
  if (base + 30 > bytes.byteLength || view.getUint32(base, true) !== SIG_LOCAL) {
    throw new ZipLogError("malformed zip archive: invalid local file header");
  }
  const bodyStart = base + 30 + view.getUint16(base + 26, true) + view.getUint16(base + 28, true);
  const bodyEnd = bodyStart + entry.packedSize;
  if (bodyEnd > bytes.byteLength) {
    throw new ZipLogError("malformed zip archive: compressed entry exceeds archive length");
  }
  const unpacked = decompressEntry(entry, bytes.subarray(bodyStart, bodyEnd), budget);
  if (unpacked.byteLength !== entry.rawSize) {
    throw new ZipLogError("unsafe zip archive: uncompressed byte count mismatches header");
  }
  if (crc32(unpacked) !== entry.checksum) {
    throw new ZipLogError("malformed zip archive: CRC-32 checksum mismatch");
  }
  return unpacked;
}

function validateCentralEntryName(entry: CentralEntry): string {
  if (entry.modeBits !== 0 && entry.modeBits !== POSIX_REGULAR) {
    throw new ZipLogError("unsafe zip archive: non-regular POSIX entry rejected");
  }
  let decodedName: string;
  try {
    decodedName = NAME_DECODER.decode(entry.nameBytes);
  } catch {
    throw new ZipLogError("malformed zip archive: entry filename is not valid UTF-8");
  }
  const checked = validateLogEntryPath(decodedName);
  if (!checked.ok) {
    throw new ZipLogError(`unsafe zip entry: ${checked.reason}`);
  }
  return checked.entryName;
}

export function extractZipLogEntries(
  zipBytes: Uint8Array,
  maxArchiveBytes: number,
): ReadonlyMap<string, Uint8Array> {
  if (!Number.isInteger(maxArchiveBytes) || maxArchiveBytes < 1) {
    throw new ZipLogError("maxArchiveBytes must be a positive integer");
  }
  if (zipBytes.byteLength < EOCD_MIN_BYTES) {
    throw new ZipLogError("malformed zip archive: buffer shorter than EOCD record");
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findEndDirectory(view, zipBytes.byteLength);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const dirOffset = view.getUint32(eocdOffset + 16, true);
  const dirLimit = dirOffset + view.getUint32(eocdOffset + 12, true);
  if (dirLimit > eocdOffset) {
    throw new ZipLogError("malformed zip archive: central directory overlaps EOCD record");
  }

  const output = new Map<string, Uint8Array>();
  let cursor = dirOffset;
  let consumedBytes = 0;

  for (let index = 0; index < totalEntries; index += 1) {
    const entry = parseCentralEntry(zipBytes, view, cursor, dirLimit);
    cursor = entry.nextOffset;
    const entryName = validateCentralEntryName(entry);
    if (output.has(entryName)) {
      throw new ZipLogError(`unsafe zip archive: duplicate entry "${entryName}"`);
    }
    if (consumedBytes + entry.rawSize > maxArchiveBytes) {
      throw new ZipLogError(`unsafe zip archive: total size exceeds ${maxArchiveBytes} bytes`);
    }
    const content = unpackPayload(zipBytes, view, entry, maxArchiveBytes - consumedBytes);
    consumedBytes += content.byteLength;
    output.set(entryName, content);
  }
  return output;
}

export function decodeLogArchive(
  zipBytes: Uint8Array,
  maxArchiveBytes: number,
): ReadonlyMap<string, string> {
  const binaryEntries = extractZipLogEntries(zipBytes, maxArchiveBytes);
  const textEntries = new Map<string, string>();
  for (const [name, payload] of binaryEntries) {
    textEntries.set(name, LOG_TEXT_DECODER.decode(payload));
  }
  return textEntries;
}
