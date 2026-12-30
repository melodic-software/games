import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { crc32, deflateRawSync } from "node:zlib";

import { generateKeyPair, OpenError, TRANSCRIPT_ENTRY } from "../core/envelope.ts";
import { defaultPolicy } from "../core/policy.ts";
import type { ProcessRunnerPort } from "../core/ports.ts";
import { createGhArtifactAdapter } from "./gh-artifact-adapter.ts";
import { createKeyLoader } from "./key-loader.ts";
import { extractSafeZipEntries, ZipExtractError } from "./zip-extract.ts";

interface ZipInputEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly method?: 0 | 8;
  readonly externalAttr?: number;
}

function buildTestZip(entries: readonly ZipInputEntry[]): Uint8Array {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const method = entry.method ?? 0;
    const raw = Buffer.from(entry.bytes);
    const body = method === 8 ? deflateRawSync(raw) : raw;
    const checksum = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum >>> 0, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    localChunks.push(local, nameBytes, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum >>> 0, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE((entry.externalAttr ?? 0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralChunks.push(central, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  const combined = Buffer.concat([...localChunks, centralDir, eocd]);
  return new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength);
}

test("extractSafeZipEntries extracts stored and deflated sealed entries and rejects Zip Slip / symlinks / oversize", () => {
  const payloadA = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const payloadB = new TextEncoder().encode("telemetry-sealed-bytes".repeat(20));
  const goodZip = buildTestZip([
    { name: "transcript.json.gz.sealed", bytes: payloadA, method: 0 },
    { name: "otel.jsonl.gz.sealed", bytes: payloadB, method: 8 },
  ]);
  const extracted = extractSafeZipEntries(goodZip, 64 * 1024);
  assert.deepEqual(extracted.get("transcript.json.gz.sealed"), payloadA);
  assert.deepEqual(extracted.get("otel.jsonl.gz.sealed"), payloadB);

  const zipSlip = buildTestZip([{ name: "../escape.sealed", bytes: payloadA }]);
  assert.throws(() => extractSafeZipEntries(zipSlip, 64 * 1024), ZipExtractError);

  const symlinkZip = buildTestZip([
    { name: "transcript.json.gz.sealed", bytes: payloadA, externalAttr: 0o120777 << 16 },
  ]);
  assert.throws(() => extractSafeZipEntries(symlinkZip, 64 * 1024), ZipExtractError);

  const fifoZip = buildTestZip([
    { name: "transcript.json.gz.sealed", bytes: payloadA, externalAttr: 0o010644 << 16 },
  ]);
  assert.throws(() => extractSafeZipEntries(fifoZip, 64 * 1024), ZipExtractError);

  assert.throws(() => extractSafeZipEntries(goodZip, 16), ZipExtractError);
});

test("extractSafeZipEntries rejects forged-header zip bomb, handles zero remainingBudget empty deflate, rejects truncated CD, and ignores spoofed EOCD in comment", () => {
  const bombPlain = Buffer.alloc(4096, 0x41);
  const bombZip = Buffer.from(
    buildTestZip([{ name: "transcript.json.gz.sealed", bytes: bombPlain, method: 8 }]),
  );
  const cdPos = bombZip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(cdPos > 0);
  bombZip.writeUInt32LE(8, cdPos + 24);
  assert.throws(
    () =>
      extractSafeZipEntries(
        new Uint8Array(bombZip.buffer, bombZip.byteOffset, bombZip.byteLength),
        64,
      ),
    ZipExtractError,
  );

  const exactPlusEmptyZip = buildTestZip([
    { name: "transcript.json.gz.sealed", bytes: new Uint8Array(16).fill(7), method: 0 },
    { name: "otel.jsonl.gz.sealed", bytes: new Uint8Array(0), method: 8 },
  ]);
  const extracted = extractSafeZipEntries(exactPlusEmptyZip, 16);
  assert.equal(extracted.get("transcript.json.gz.sealed")?.byteLength, 16);
  assert.equal(extracted.get("otel.jsonl.gz.sealed")?.byteLength, 0);

  const truncatedCdZip = Buffer.from(
    buildTestZip([{ name: "transcript.json.gz.sealed", bytes: new Uint8Array([1, 2]), method: 0 }]),
  );
  const truncCdPos = truncatedCdZip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  truncatedCdZip.writeUInt16LE(999, truncCdPos + 30);
  assert.throws(
    () =>
      extractSafeZipEntries(
        new Uint8Array(truncatedCdZip.buffer, truncatedCdZip.byteOffset, truncatedCdZip.byteLength),
        1024,
      ),
    ZipExtractError,
  );

  const baseZip = Buffer.from(
    buildTestZip([{ name: "transcript.json.gz.sealed", bytes: new Uint8Array([3, 4]), method: 0 }]),
  );
  const fakeComment = Buffer.from([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0]);
  baseZip.writeUInt16LE(fakeComment.length, baseZip.length - 2);
  const withComment = Buffer.concat([baseZip, fakeComment]);
  const fromCommented = extractSafeZipEntries(
    new Uint8Array(withComment.buffer, withComment.byteOffset, withComment.byteLength),
    1024,
  );
  assert.deepEqual(fromCommented.get("transcript.json.gz.sealed"), new Uint8Array([3, 4]));
});

test("gh-artifact-adapter validates limit and artifactId before calling gh", async () => {
  const adapter = createGhArtifactAdapter({
    exec: async () => assert.fail("runner must not be called for invalid query"),
  });
  await assert.rejects(() => adapter.listArtifacts({ repo: "owner/demo", limit: 0 }), /limit/);
  await assert.rejects(() => adapter.listArtifacts({ repo: "owner/demo", limit: 101 }), /limit/);
  await assert.rejects(
    () => adapter.listArtifacts({ repo: "owner/demo", limit: Number.NaN }),
    /limit/,
  );
  await assert.rejects(
    () => adapter.listArtifacts({ repo: "owner/demo", artifactId: 0, limit: 10 }),
    /artifact id/,
  );
});

test("key-loader resolves --key-file, inline env, path env, XDG_CONFIG_HOME, and fails fast when missing", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "lane-key-loader-"));
  try {
    const policy = defaultPolicy();
    const pairA = await generateKeyPair();
    const pairB = await generateKeyPair();
    const filePath = join(tmp, "explicit.pem");
    await writeFile(filePath, pairA.privatePem, { mode: 0o600 });

    const xdgDir = join(tmp, "xdg");
    const xdgKeyFile = join(xdgDir, policy.xdgKeyRelativePath);
    await writeFile(join(tmp, "env-path.jwk"), JSON.stringify(pairB.privateJwk), { mode: 0o600 });

    const fromExplicit = await createKeyLoader({}).loadPrivateKey({ keyFile: filePath, policy });
    assert.equal(fromExplicit.bundle.keyId, pairA.keyId);

    const fromInlineEnv = await createKeyLoader({
      [policy.defaultKeyEnvVar]: pairB.privateBase64,
    }).loadPrivateKey({ policy });
    assert.equal(fromInlineEnv.bundle.keyId, pairB.keyId);

    const fromPathEnv = await createKeyLoader({
      [policy.defaultKeyPathEnvVar]: join(tmp, "env-path.jwk"),
    }).loadPrivateKey({ policy });
    assert.equal(fromPathEnv.bundle.keyId, pairB.keyId);

    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(xdgDir, "lane-transcript-pull"), { recursive: true });
    await writeFile(xdgKeyFile, pairA.privatePem, { mode: 0o600 });
    const fromXdg = await createKeyLoader({ XDG_CONFIG_HOME: xdgDir }).loadPrivateKey({ policy });
    assert.equal(fromXdg.bundle.keyId, pairA.keyId);

    await assert.rejects(
      () => createKeyLoader({ XDG_CONFIG_HOME: join(tmp, "empty-xdg") }).loadPrivateKey({ policy }),
      OpenError,
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("gh-artifact-adapter handles run_download staging and rejects symlink inside staging dir", async () => {
  const sealedBytes = new Uint8Array([9, 8, 7, 6]);
  const runner: ProcessRunnerPort = {
    exec: async (_command, args) => {
      const dirIndex = args.indexOf("--dir");
      const dir = dirIndex >= 0 ? args[dirIndex + 1] : undefined;
      if (dir) {
        await writeFile(join(dir, TRANSCRIPT_ENTRY), sealedBytes);
      }
      return {
        code: 0,
        stdoutText: "",
        stdoutBytes: new Uint8Array(0),
        stderrText: "",
        timedOut: false,
        notFound: false,
      };
    },
  };
  const adapter = createGhArtifactAdapter(runner);
  const res = await adapter.downloadSingle({
    repo: "owner/demo",
    artifact: {
      kind: "matched",
      id: 42,
      name: "lane-transcript-job-1",
      runId: "100",
      jobId: "job",
      attempt: 1,
      sizeBytes: 4,
      createdAt: "2026-12-01T00:00:00Z",
    },
    strategy: "run_download",
    maxArchiveBytes: 1024,
  });
  assert.deepEqual(res.entries.get(TRANSCRIPT_ENTRY), sealedBytes);

  const evilRunner: ProcessRunnerPort = {
    exec: async (_command, args) => {
      const dirIndex = args.indexOf("--dir");
      const dir = dirIndex >= 0 ? args[dirIndex + 1] : undefined;
      if (dir) {
        await symlink("/etc/hosts", join(dir, TRANSCRIPT_ENTRY));
      }
      return {
        code: 0,
        stdoutText: "",
        stdoutBytes: new Uint8Array(0),
        stderrText: "",
        timedOut: false,
        notFound: false,
      };
    },
  };
  await assert.rejects(
    () =>
      createGhArtifactAdapter(evilRunner).downloadSingle({
        repo: "owner/demo",
        artifact: {
          kind: "matched",
          id: 43,
          name: "lane-transcript-job-1",
          runId: "100",
          jobId: "job",
          attempt: 1,
          sizeBytes: 4,
          createdAt: "2026-12-01T00:00:00Z",
        },
        strategy: "run_download",
        maxArchiveBytes: 1024,
      }),
    /regular file/,
  );
});
