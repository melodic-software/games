import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { crc32, deflateRawSync, gzipSync } from "node:zlib";

import {
  parsePublicKey,
  sealRecord,
  TRANSCRIPT_ENTRY,
  TRANSCRIPT_PAYLOAD,
} from "../core/envelope.ts";
import { defaultPolicy } from "../core/policy.ts";
import type { CommandProbePort, ProcessRunnerPort } from "../core/ports.ts";
import { createGhArtifactAdapter } from "../node/gh-artifact-adapter.ts";
import { createKeyLoader } from "../node/key-loader.ts";
import { EXIT_MISSING_DEPENDENCY } from "../node/preflight.ts";
import { execProcess } from "../node/process-runner.ts";
import { type CliRuntime, runCli } from "./lane-transcript-pull.ts";

function buildSingleEntryZip(name: string, payload: Uint8Array): Uint8Array {
  const nameBytes = Buffer.from(name, "utf8");
  const raw = Buffer.from(payload);
  const body = deflateRawSync(raw);
  const checksum = crc32(raw) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(0x0314, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  const cdOffset = local.length + nameBytes.length + body.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nameBytes.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  const out = Buffer.concat([local, nameBytes, body, central, nameBytes, eocd]);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

const CLI_SCRIPT = join(import.meta.dirname, "lane-transcript-pull.ts");

const LEGACY_SEALED_BASE64 =
  "AYLasyqa7f+0/kPNMrXfeKBWNdPPZeVvzlXPVgumfmqrcUGlt4dJDSH/9leA64+NUhv+IstHfAJ5nDCrbsKluMOxd9NEFdq5F0IyjJOxmKdwllpAXm6j530y7yD60dgbVYWFcHv8YNkcglt0O27Rg9RHsADaieaErh/+1t7mj2P9dz7lppwTM+29ErPpTTab1jlsjIKHfaaJspEBgsBOdkZaiedOuO+cRy2/QmNxQlN+cEOP";
const LEGACY_EXPECTED_JSON =
  '[{"type":"system","subtype":"init","model":"demo-model"},{"type":"result","subtype":"success","is_error":false,"num_turns":2}]';

function syntheticKeyBase64(): string {
  const prefix = Buffer.from("302e020100300506032b656e04220420", "hex");
  return Buffer.concat([prefix, Buffer.alloc(32, 0x42)]).toString("base64");
}

function makeRuntime(options: {
  readonly ghAvailable: boolean;
  readonly runDownloadAvailable?: boolean;
  readonly runner?: ProcessRunnerPort;
  readonly env?: NodeJS.ProcessEnv;
}): { readonly runtime: CliRuntime; readonly out: () => string; readonly err: () => string } {
  const stdoutBuf: string[] = [];
  const stderrBuf: string[] = [];
  const probePort: CommandProbePort = {
    resolveBinary: async (binary) =>
      binary === "gh" && options.ghAvailable ? "/usr/bin/gh" : undefined,
    probeCommand: async (binary, args) => {
      if (binary !== "gh" || !options.ghAvailable) {
        return { available: false, detail: "gh not found on PATH" };
      }
      if (args[0] === "run" && args[1] === "download" && options.runDownloadAvailable === false) {
        return { available: false, detail: "gh run download unavailable" };
      }
      return { available: true, binaryPath: "/usr/bin/gh", version: "2.65.0" };
    },
  };
  const fallbackRunner: ProcessRunnerPort = options.runner ?? {
    exec: async () => ({
      code: 1,
      stdoutText: "",
      stdoutBytes: new Uint8Array(0),
      stderrText: "unexpected command",
      timedOut: false,
      notFound: false,
    }),
  };
  const runtime: CliRuntime = {
    policy: defaultPolicy(),
    probePort,
    artifactPort: createGhArtifactAdapter(fallbackRunner),
    keyPort: createKeyLoader(options.env ?? {}),
    stdout: (text) => {
      stdoutBuf.push(text);
    },
    stderr: (text) => {
      stderrBuf.push(text);
    },
  };
  return { runtime, out: () => stdoutBuf.join(""), err: () => stderrBuf.join("") };
}

test("contract: preflight exits 2 with Install hint when gh is missing and emits stderr advisory on fallback", async () => {
  const missing = makeRuntime({ ghAvailable: false });
  assert.equal(await runCli(["preflight"], missing.runtime), EXIT_MISSING_DEPENDENCY);
  assert.ok(missing.err().includes("gh"));
  assert.ok(missing.err().includes("Install:"));

  const degraded = makeRuntime({ ghAvailable: true, runDownloadAvailable: false });
  assert.equal(await runCli(["preflight"], degraded.runtime), 0);
  assert.ok(degraded.out().includes("strategy=api_zip"));
  assert.ok(degraded.err().includes("preferred_unavailable"));
  assert.ok(degraded.err().includes("Install:"));
});

test("validation: invalid --limit and malformed --artifact exit 2", async () => {
  for (const badLimit of ["abc", "0", "-5", "101", "10xyz"]) {
    const run = makeRuntime({ ghAvailable: true });
    assert.equal(
      await runCli(["list", "--repo", "owner/demo", "--limit", badLimit], run.runtime),
      2,
    );
  }
  const badArtifact = makeRuntime({ ghAvailable: true });
  assert.equal(
    await runCli(["pull", "--repo", "owner/demo", "--artifact", "501evil"], badArtifact.runtime),
    2,
  );
});

test("integration: mocked gh list and pull via api_zip fallback decrypts ci-workflows sealed fixture", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "lane-pull-e2e-"));
  try {
    const sealedBytes = Buffer.from(LEGACY_SEALED_BASE64, "base64");
    const zipBytes = buildSingleEntryZip(
      TRANSCRIPT_ENTRY,
      new Uint8Array(sealedBytes.buffer, sealedBytes.byteOffset, sealedBytes.byteLength),
    );
    const artifactWire = {
      id: 501,
      name: "lane-transcript-verify-job_01-1",
      size_in_bytes: zipBytes.byteLength,
      expired: false,
      created_at: "2026-12-20T10:00:00Z",
      workflow_run: { id: 9876543210, head_repository_id: 11, repository_id: 11 },
    };
    const runner: ProcessRunnerPort = {
      exec: async (_command, args) => {
        const endpoint = args[1] ?? "";
        if (endpoint.endsWith("/zip")) {
          return {
            code: 0,
            stdoutText: "",
            stdoutBytes: zipBytes,
            stderrText: "",
            timedOut: false,
            notFound: false,
          };
        }
        const body = endpoint.endsWith("/artifacts/501")
          ? JSON.stringify(artifactWire)
          : JSON.stringify({ artifacts: [artifactWire] });
        const raw = Buffer.from(body, "utf8");
        return {
          code: 0,
          stdoutText: body,
          stdoutBytes: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength),
          stderrText: "",
          timedOut: false,
          notFound: false,
        };
      },
    };
    const env = { LANE_TRANSCRIPT_PRIVATE_KEY: syntheticKeyBase64() };

    const listed = makeRuntime({ ghAvailable: true, runDownloadAvailable: false, runner, env });
    assert.equal(
      await runCli(
        ["list", "--repo", "owner/demo", "--run", "9876543210", "--json"],
        listed.runtime,
      ),
      0,
    );
    const listJson = JSON.parse(listed.out()) as { readonly count: number };
    assert.equal(listJson.count, 1);

    const outDir = join(tmp, "out");
    const pulled = makeRuntime({ ghAvailable: true, runDownloadAvailable: false, runner, env });
    const pullCode = await runCli(
      ["pull", "--repo", "owner/demo", "--artifact", "501", "--out", outDir, "--json"],
      pulled.runtime,
    );
    assert.equal(pullCode, 0);
    const pullJson = JSON.parse(pulled.out()) as {
      readonly strategy: string;
      readonly advisories: ReadonlyArray<{ readonly code: string; readonly installHint: string }>;
      readonly files: ReadonlyArray<{ readonly transcriptPath: string }>;
    };
    assert.equal(pullJson.strategy, "api_zip");
    assert.equal(pullJson.advisories.length, 1);
    assert.equal(pullJson.advisories[0]?.code, "preferred_unavailable");
    assert.ok(pullJson.advisories[0]?.installHint.includes("gh upgrade"));

    const writtenPath = pullJson.files[0]?.transcriptPath;
    assert.ok(writtenPath);
    assert.equal(await readFile(writtenPath, "utf8"), LEGACY_EXPECTED_JSON);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("integration: keygen + seal + CLI decrypt round-trip without leaking private key", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "lane-keygen-e2e-"));
  try {
    const keyDir = join(tmp, "keys");
    const kg = makeRuntime({ ghAvailable: true });
    assert.equal(await runCli(["keygen", "--out-dir", keyDir, "--json"], kg.runtime), 0);
    assert.equal(kg.out().includes("BEGIN PRIVATE KEY"), false);
    assert.equal(kg.err().includes("BEGIN PRIVATE KEY"), false);

    const privatePath = join(keyDir, "private.pem");
    const privStat = await stat(privatePath);
    assert.equal(privStat.mode & 0o777, 0o600);
    const originalPrivate = await readFile(privatePath, "utf8");
    const kgRetry = makeRuntime({ ghAvailable: true });
    assert.equal(await runCli(["keygen", "--out-dir", keyDir], kgRetry.runtime), 1);
    assert.equal(await readFile(privatePath, "utf8"), originalPrivate);

    const pubLine = await readFile(join(keyDir, "public.txt"), "utf8");
    const pub = await parsePublicKey(pubLine);
    const sample = JSON.stringify([{ type: "result", subtype: "success" }]);
    const sealed = await sealRecord({
      recipient: pub,
      payloadName: TRANSCRIPT_PAYLOAD,
      plaintext: new Uint8Array(gzipSync(Buffer.from(sample, "utf8"))),
      runId: "12345",
      jobId: "smoke-job",
    });
    const sealedFile = join(tmp, "12345-1-smoke-job.transcript.json.gz.sealed");
    await writeFile(sealedFile, sealed);

    const decOut = join(tmp, "decrypted.json");
    const dec = makeRuntime({ ghAvailable: true });
    const decCode = await runCli(
      [
        "decrypt",
        "--in",
        sealedFile,
        "--key-file",
        join(keyDir, "private.pem"),
        "--gunzip",
        "--out",
        decOut,
        "--json",
      ],
      dec.runtime,
    );
    assert.equal(decCode, 0);
    assert.equal(await readFile(decOut, "utf8"), sample);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("smoke: CLI --help executes as a real Node subprocess with zero dollar signs", async () => {
  const outcome = await execProcess(process.execPath, [CLI_SCRIPT, "--help"], {
    timeoutMs: 10_000,
  });
  assert.equal(outcome.code, 0);
  assert.ok(outcome.stdoutText.includes("preflight"));
  assert.ok(outcome.stdoutText.includes("decrypt"));
  assert.ok(outcome.stdoutText.includes("keygen"));
  assert.equal(outcome.stdoutText.includes("$"), false);
});
