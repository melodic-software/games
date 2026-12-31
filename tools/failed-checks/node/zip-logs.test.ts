import assert from "node:assert/strict";
import test from "node:test";
import { crc32, deflateRawSync } from "node:zlib";

import { decodeLogArchive, extractZipLogEntries, ZipLogError } from "./zip-logs.ts";

interface SyntheticEntry {
  readonly name: string;
  readonly content: Uint8Array;
  readonly method?: number;
  readonly externalAttr?: number;
  readonly claimedUncompressedSize?: number;
  readonly claimedCrc?: number;
  readonly overrideCompressed?: Uint8Array;
}

function buildZip(entries: readonly SyntheticEntry[], comment = new Uint8Array(0)): Uint8Array {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const method = entry.method ?? 8;
    const rawBuf = Buffer.from(entry.content);
    const compressed =
      entry.overrideCompressed === undefined
        ? method === 8
          ? deflateRawSync(rawBuf)
          : rawBuf
        : Buffer.from(entry.overrideCompressed);
    const crc = entry.claimedCrc ?? crc32(rawBuf);
    const uncompressedSize = entry.claimedUncompressedSize ?? rawBuf.byteLength;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc >>> 0, 14);
    lfh.writeUInt32LE(compressed.byteLength, 18);
    lfh.writeUInt32LE(uncompressedSize, 22);
    lfh.writeUInt16LE(nameBuf.byteLength, 26);
    localParts.push(lfh, nameBuf, compressed);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(3 << 8, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc >>> 0, 16);
    cd.writeUInt32LE(compressed.byteLength, 20);
    cd.writeUInt32LE(uncompressedSize, 24);
    cd.writeUInt16LE(nameBuf.byteLength, 28);
    cd.writeUInt32LE((entry.externalAttr ?? 0o100644 << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lfh.byteLength + nameBuf.byteLength + compressed.byteLength;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(comment.byteLength, 20);

  const merged = Buffer.concat([...localParts, cdBuf, eocd, Buffer.from(comment)]);
  return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
}

test("zip-logs: extracts multi-job stored and deflated Actions log entries", () => {
  const zip = buildZip([
    { name: "build/1_Set up job.txt", content: Buffer.from("setup ok\n"), method: 0 },
    {
      name: "test/2_Run tests.txt",
      content: Buffer.from("FAIL unit\n##[error]assertion failed\n"),
      method: 8,
    },
  ]);
  const decoded = decodeLogArchive(zip, 1024 * 64);
  assert.equal(decoded.size, 2);
  assert.equal(decoded.get("build/1_Set up job.txt"), "setup ok\n");
  assert.equal(decoded.get("test/2_Run tests.txt"), "FAIL unit\n##[error]assertion failed\n");
});

test("security: rejects forged-header zip bomb catching inflateRawSync RangeError as ZipLogError", () => {
  const bombPayload = Buffer.alloc(32 * 1024, 0x41);
  const zip = buildZip([
    {
      name: "job/bomb.txt",
      content: bombPayload,
      method: 8,
      claimedUncompressedSize: 16,
    },
  ]);
  assert.throws(() => extractZipLogEntries(zip, 1024), ZipLogError);
});

test("security: rejects Zip Slip traversal, absolute paths, and non-regular POSIX modes", () => {
  const badNames = [
    "../escape.txt",
    "job/../../escape.txt",
    "/etc/passwd",
    "job\\..\\escape.txt",
    "C:/Windows/win.ini",
    "job/null\0byte.txt",
  ];
  for (const name of badNames) {
    const zip = buildZip([{ name, content: Buffer.from("x") }]);
    assert.throws(() => extractZipLogEntries(zip, 1024), ZipLogError, `expected reject: ${name}`);
  }

  for (const badAttr of [0o120777 << 16, 0o040755 << 16, 0o010644 << 16]) {
    const zip = buildZip([
      { name: "job/link.txt", content: Buffer.from("target"), externalAttr: badAttr },
    ]);
    assert.throws(() => extractZipLogEntries(zip, 1024), ZipLogError);
  }
});

test("security: rejects EOCD comment spoofing, duplicates, bad CRC, and handles remainingBudget === 0", () => {
  const baseZip = buildZip([{ name: "job/a.txt", content: Buffer.from("hello") }]);
  const spoofed = Buffer.concat([Buffer.from(baseZip), Buffer.from("extra-trailing")]);
  assert.throws(() => extractZipLogEntries(new Uint8Array(spoofed), 1024), ZipLogError);

  const dupZip = buildZip([
    { name: "job/a.txt", content: Buffer.from("one") },
    { name: "job/a.txt", content: Buffer.from("two") },
  ]);
  assert.throws(() => extractZipLogEntries(dupZip, 1024), ZipLogError);

  const badCrc = buildZip([
    { name: "job/a.txt", content: Buffer.from("hello"), claimedCrc: 0xdeadbeef },
  ]);
  assert.throws(() => extractZipLogEntries(badCrc, 1024), ZipLogError);

  const exactBudget = buildZip([
    { name: "job/first.txt", content: Buffer.from("12345"), method: 8 },
    { name: "job/empty.txt", content: new Uint8Array(0), method: 8 },
  ]);
  const extracted = extractZipLogEntries(exactBudget, 5);
  assert.equal(extracted.get("job/first.txt")?.byteLength, 5);
  assert.equal(extracted.get("job/empty.txt")?.byteLength, 0);

  const overBudgetEmptyClaim = buildZip([
    { name: "job/first.txt", content: Buffer.from("12345"), method: 8 },
    {
      name: "job/sneaky.txt",
      content: Buffer.from("X"),
      method: 8,
      claimedUncompressedSize: 0,
    },
  ]);
  assert.throws(() => extractZipLogEntries(overBudgetEmptyClaim, 5), ZipLogError);
});
