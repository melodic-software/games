import assert from "node:assert/strict";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import {
  AUTH_TAG_BYTES,
  generateKeyPair,
  HEADER_BYTES,
  OpenError,
  openRecord,
  parsePrivateKey,
  parsePublicKey,
  SealError,
  sealRecord,
  TRANSCRIPT_PAYLOAD,
} from "./envelope.ts";

const LEGACY_VECTOR = {
  keyId: "82dab32a9aedffb4",
  publicLine: "x25519 82dab32a9aedffb4 EyxEK+AQ+9V+cmAzKKp25x/MwVA6riGTJ9FNnJmT9HI=",
  runId: "9876543210",
  jobId: "verify-job_01",
  payloadName: TRANSCRIPT_PAYLOAD,
  sealedBase64:
    "AYLasyqa7f+0/kPNMrXfeKBWNdPPZeVvzlXPVgumfmqrcUGlt4dJDSH/9leA64+NUhv+IstHfAJ5nDCrbsKluMOxd9NEFdq5F0IyjJOxmKdwllpAXm6j530y7yD60dgbVYWFcHv8YNkcglt0O27Rg9RHsADaieaErh/+1t7mj2P9dz7lppwTM+29ErPpTTab1jlsjIKHfaaJspEBgsBOdkZaiedOuO+cRy2/QmNxQlN+cEOP",
  expectedJson:
    '[{"type":"system","subtype":"init","model":"demo-model"},{"type":"result","subtype":"success","is_error":false,"num_turns":2}]',
} as const;

const PKCS8_X25519_PREFIX_HEX = "302e020100300506032b656e04220420";

function syntheticTestPrivateBase64(fillByte: number): string {
  const prefix = Buffer.from(PKCS8_X25519_PREFIX_HEX, "hex");
  const seed = Buffer.alloc(32, fillByte);
  return Buffer.concat([prefix, seed]).toString("base64");
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function* shrinkBytes(input: Uint8Array): Generator<Uint8Array> {
  if (input.byteLength === 0) {
    return;
  }
  yield new Uint8Array(0);
  if (input.byteLength > 1) {
    const mid = Math.floor(input.byteLength / 2);
    yield input.subarray(0, mid);
    yield input.subarray(mid);
    yield input.subarray(0, input.byteLength - 1);
  }
  for (let i = 0; i < Math.min(input.byteLength, 8); i += 1) {
    if (input[i] !== 0) {
      const reduced = input.slice();
      reduced[i] = Math.floor((reduced[i] ?? 0) / 2);
      yield reduced;
    }
  }
}

async function checkProperty<T>(
  name: string,
  cases: readonly T[],
  shrink: (value: T) => Iterable<T>,
  predicate: (value: T) => Promise<boolean>,
): Promise<void> {
  for (const sample of cases) {
    if (await predicate(sample)) {
      continue;
    }
    let minimal = sample;
    let shrunk = true;
    while (shrunk) {
      shrunk = false;
      for (const candidate of shrink(minimal)) {
        if (!(await predicate(candidate))) {
          minimal = candidate;
          shrunk = true;
          break;
        }
      }
    }
    assert.fail(`property "${name}" failed; shrunk counterexample: ${String(minimal)}`);
  }
}

function randomPayload(rng: () => number, index: number): Uint8Array {
  if (index === 0) {
    return new Uint8Array(0);
  }
  if (index === 1) {
    return new TextEncoder().encode('{"unicode":"日本語 🚀 café — naïve"}\n');
  }
  if (index === 2) {
    const lines = Array.from({ length: 120 }, (_, n) =>
      JSON.stringify({ seq: n, text: `line-${n}-${"x".repeat(40)}` }),
    );
    return new TextEncoder().encode(`${lines.join("\n")}\n`);
  }
  const length = Math.floor(rng() * 2048);
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = Math.floor(rng() * 256);
  }
  return bytes;
}

test("contract: opens exact wire-format fixture sealed by ci-workflows upload-lane-transcript", async () => {
  const priv = await parsePrivateKey(syntheticTestPrivateBase64(0x42));
  assert.equal(priv.keyId, LEGACY_VECTOR.keyId);
  const pub = await parsePublicKey(LEGACY_VECTOR.publicLine);
  assert.equal(pub.keyId, LEGACY_VECTOR.keyId);

  const sealed = Buffer.from(LEGACY_VECTOR.sealedBase64, "base64");
  const openedGz = await openRecord({
    recipient: priv,
    expectedKeyIds: [LEGACY_VECTOR.keyId],
    payloadName: LEGACY_VECTOR.payloadName,
    record: new Uint8Array(sealed.buffer, sealed.byteOffset, sealed.byteLength),
    runId: LEGACY_VECTOR.runId,
    jobId: LEGACY_VECTOR.jobId,
  });
  const plainJson = gunzipSync(openedGz).toString("utf8");
  assert.equal(plainJson, LEGACY_VECTOR.expectedJson);
});

test("property: arbitrary payloads round-trip byte-for-byte with seeded PRNG + shrinker", async () => {
  const rng = mulberry32(20261230);
  const generated = await generateKeyPair();
  const recipientPub = await parsePublicKey(generated.publicLine);
  const recipientFromBase64 = await parsePrivateKey(generated.privateBase64);
  const recipientFromPem = await parsePrivateKey(generated.privatePem);
  const recipientFromJwk = await parsePrivateKey(JSON.stringify(generated.privateJwk));

  assert.equal(recipientFromBase64.keyId, generated.keyId);
  assert.equal(recipientFromPem.keyId, generated.keyId);
  assert.equal(recipientFromJwk.keyId, generated.keyId);

  const payloads = Array.from({ length: 24 }, (_, idx) => randomPayload(rng, idx));
  const recipients = [recipientFromBase64, recipientFromPem, recipientFromJwk] as const;

  await checkProperty("unseal(seal(x)) === x", payloads, shrinkBytes, async (plaintext) => {
    const sealed = await sealRecord({
      recipient: recipientPub,
      payloadName: TRANSCRIPT_PAYLOAD,
      plaintext,
      runId: "424242",
      jobId: "lane-job_01",
    });
    const recipient = recipients[plaintext.byteLength % recipients.length];
    assert.ok(recipient);
    const opened = await openRecord({
      recipient,
      payloadName: TRANSCRIPT_PAYLOAD,
      record: sealed,
      runId: "424242",
      jobId: "lane-job_01",
    });
    return Buffer.compare(opened, plaintext) === 0;
  });
});

test("property: single-bit tamper in header, epk, nonce, ciphertext, or tag ALWAYS rejects", async () => {
  const rng = mulberry32(99112233);
  const generated = await generateKeyPair();
  const recipientPub = await parsePublicKey(generated.publicLine);
  const recipientPriv = await parsePrivateKey(generated.privatePem);
  const plaintext = new TextEncoder().encode('{"event":"turn","content":"sensitive-transcript"}\n');
  const sealed = await sealRecord({
    recipient: recipientPub,
    payloadName: TRANSCRIPT_PAYLOAD,
    plaintext,
    runId: "77777",
    jobId: "review-p01-primary",
  });

  assert.equal(sealed.byteLength, HEADER_BYTES + plaintext.byteLength + AUTH_TAG_BYTES);

  const criticalPositions = [
    0,
    1,
    8,
    9,
    25,
    40,
    41,
    52,
    HEADER_BYTES,
    HEADER_BYTES + Math.floor(plaintext.byteLength / 2),
    sealed.byteLength - AUTH_TAG_BYTES,
    sealed.byteLength - 1,
  ];
  for (let i = 0; i < 16; i += 1) {
    criticalPositions.push(Math.floor(rng() * sealed.byteLength));
  }

  for (const offset of criticalPositions) {
    const bit = 1 << Math.floor(rng() * 8);
    const mutated = sealed.slice();
    mutated[offset] = (mutated[offset] ?? 0) ^ bit;
    await assert.rejects(
      () =>
        openRecord({
          recipient: recipientPriv,
          payloadName: TRANSCRIPT_PAYLOAD,
          record: mutated,
          runId: "77777",
          jobId: "review-p01-primary",
        }),
      OpenError,
      `expected rejection when flipping bit 0x${bit.toString(16)} at offset ${offset}`,
    );
  }
});

test("security: wrong private key, wrong AAD binding, and truncated records ALWAYS reject", async () => {
  const first = await generateKeyPair();
  const second = await generateKeyPair();
  const pubFirst = await parsePublicKey(first.publicLine);
  const privFirst = await parsePrivateKey(first.privatePem);
  const privSecond = await parsePrivateKey(second.privatePem);

  const sealed = await sealRecord({
    recipient: pubFirst,
    payloadName: TRANSCRIPT_PAYLOAD,
    plaintext: new TextEncoder().encode("payload"),
    runId: "1001",
    jobId: "job-a",
  });

  await assert.rejects(
    () =>
      openRecord({
        recipient: privSecond,
        expectedKeyIds: [first.keyId, second.keyId],
        payloadName: TRANSCRIPT_PAYLOAD,
        record: sealed,
        runId: "1001",
        jobId: "job-a",
      }),
    OpenError,
  );
  await assert.rejects(
    () =>
      openRecord({
        recipient: privFirst,
        payloadName: TRANSCRIPT_PAYLOAD,
        record: sealed,
        runId: "1002",
        jobId: "job-a",
      }),
    OpenError,
  );
  await assert.rejects(
    () =>
      openRecord({
        recipient: privFirst,
        payloadName: TRANSCRIPT_PAYLOAD,
        record: sealed,
        runId: "1001",
        jobId: "job-b",
      }),
    OpenError,
  );
  await assert.rejects(
    () =>
      openRecord({
        recipient: privFirst,
        payloadName: "otel.jsonl.gz",
        record: sealed,
        runId: "1001",
        jobId: "job-a",
      }),
    OpenError,
  );
  await assert.rejects(
    () =>
      openRecord({
        recipient: privFirst,
        payloadName: TRANSCRIPT_PAYLOAD,
        record: sealed.subarray(0, HEADER_BYTES + AUTH_TAG_BYTES - 1),
        runId: "1001",
        jobId: "job-a",
      }),
    OpenError,
  );
});

test("validation: malformed keys and invalid seal parameters throw typed errors", async () => {
  await assert.rejects(() => parsePublicKey("x25519 0000000000000000 invalid"), SealError);
  await assert.rejects(() => parsePrivateKey(""), OpenError);
  await assert.rejects(() => parsePrivateKey("not-base64!!!"), OpenError);
  await assert.rejects(() => parsePrivateKey('{"kty":"RSA"}'), OpenError);

  const generated = await generateKeyPair();
  const pub = await parsePublicKey(generated.publicLine);
  await assert.rejects(
    () =>
      sealRecord({
        recipient: pub,
        payloadName: "../Escape",
        plaintext: new Uint8Array([1]),
        runId: "100",
        jobId: "job-a",
      }),
    SealError,
  );
});

test("shrinker reduces failing byte array to minimal non-empty counterexample", async () => {
  const start = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2]);
  const shrunkCandidates = [...shrinkBytes(start)];
  assert.ok(shrunkCandidates.some((c) => c.byteLength === 0));
  assert.ok(shrunkCandidates.some((c) => c.byteLength === 4));
});
