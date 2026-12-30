import {
  fromHex,
  type GeneratedKeyPair,
  generateKeyPair,
  joinBytes,
  keyIdOf,
  NO_KEY_MESSAGE,
  OpenError,
  type PrivateKeyBundle,
  PUBLIC_KEY_LINE_RE,
  type PublicKeyBundle,
  parsePrivateKey,
  parsePublicKey,
  SealError,
  toArrayBuffer,
  toHex,
} from "./key-material.ts";

export {
  type GeneratedKeyPair,
  generateKeyPair,
  keyIdOf,
  NO_KEY_MESSAGE,
  OpenError,
  type PrivateKeyBundle,
  PUBLIC_KEY_LINE_RE,
  type PublicKeyBundle,
  parsePrivateKey,
  parsePublicKey,
  SealError,
};

export const ENVELOPE_VERSION = 1;
export const TRANSCRIPT_PAYLOAD = "transcript.json.gz";
export const TRANSCRIPT_ENTRY = `${TRANSCRIPT_PAYLOAD}.sealed`;
export const TELEMETRY_PAYLOAD = "otel.jsonl.gz";
export const TELEMETRY_ENTRY = `${TELEMETRY_PAYLOAD}.sealed`;
export const HEADER_BYTES = 1 + 8 + 32 + 12;
export const AUTH_TAG_BYTES = 16;

export const PAYLOAD_NAME_RE = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
export const JOB_ID_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,99}$/;
export const RUN_ID_RE = /^[1-9][0-9]{0,19}$/;

const UTF8 = new TextEncoder();

export interface SealRequest {
  readonly recipient: PublicKeyBundle;
  readonly payloadName: string;
  readonly plaintext: Uint8Array;
  readonly runId: string;
  readonly jobId: string;
}

export interface OpenRequest {
  readonly recipient: PrivateKeyBundle;
  readonly expectedKeyIds?: readonly string[];
  readonly payloadName: string;
  readonly record: Uint8Array;
  readonly runId: string;
  readonly jobId: string;
}

interface DeriveAesInput {
  readonly sharedBits: ArrayBuffer;
  readonly epk: Uint8Array;
  readonly recipientRaw: Uint8Array;
  readonly bound: Uint8Array;
  readonly header: Uint8Array;
  readonly usage: "encrypt" | "decrypt";
}

const mismatch = (detail: string): OpenError =>
  new OpenError(`sealed-mismatch: ${detail}; nothing is opened`);

const bindContext = (payloadName: string, runId: string, jobId: string): Uint8Array =>
  UTF8.encode(`lane-output/v${ENVELOPE_VERSION}\x00${payloadName}\x00${runId}\x00${jobId}`);

async function deriveAesKey(input: DeriveAesInput): Promise<CryptoKey> {
  const salt = joinBytes([input.epk, input.recipientRaw]);
  const hkdfContext = joinBytes([input.bound, new Uint8Array([0]), input.header]);
  const baseKey = await globalThis.crypto.subtle.importKey("raw", input.sharedBits, "HKDF", false, [
    "deriveKey",
  ]);
  return globalThis.crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: toArrayBuffer(salt), info: toArrayBuffer(hkdfContext) },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    [input.usage],
  );
}

export async function sealRecord(request: SealRequest): Promise<Uint8Array> {
  if (!PAYLOAD_NAME_RE.test(request.payloadName)) {
    throw new SealError(
      `the payload name ${JSON.stringify(request.payloadName)} is not a lower-case file name`,
    );
  }
  if (!RUN_ID_RE.test(String(request.runId))) {
    throw new SealError("runId is not a valid positive numeric run id");
  }
  if (!JOB_ID_RE.test(request.jobId)) {
    throw new SealError("jobId is not a valid job key");
  }
  const bound = bindContext(request.payloadName, String(request.runId), request.jobId);
  const ephemeral = (await globalThis.crypto.subtle.generateKey({ name: "X25519" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const epk = new Uint8Array(await globalThis.crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const header = joinBytes([
    new Uint8Array([ENVELOPE_VERSION]),
    fromHex(request.recipient.keyId),
    epk,
    nonce,
  ]);
  const shared = await globalThis.crypto.subtle.deriveBits(
    { name: "X25519", public: request.recipient.key },
    ephemeral.privateKey,
    256,
  );
  const aesKey = await deriveAesKey({
    sharedBits: shared,
    epk,
    recipientRaw: request.recipient.raw,
    bound,
    header,
    usage: "encrypt",
  });
  const sealedBody = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(joinBytes([header, bound])),
        tagLength: AUTH_TAG_BYTES * 8,
      },
      aesKey,
      toArrayBuffer(request.plaintext),
    ),
  );
  return joinBytes([header, sealedBody]);
}

export async function openRecord(request: OpenRequest): Promise<Uint8Array> {
  const { recipient, payloadName, record, runId, jobId } = request;
  const expectedKeyIds = request.expectedKeyIds ?? [recipient.keyId];
  if (record.byteLength < HEADER_BYTES + AUTH_TAG_BYTES) {
    throw mismatch(`the ${payloadName} record is truncated`);
  }
  const header = record.subarray(0, HEADER_BYTES);
  if (header[0] !== ENVELOPE_VERSION) {
    throw mismatch(`the ${payloadName} record has an unknown version`);
  }
  const keyId = toHex(header.subarray(1, 9));
  if (!expectedKeyIds.includes(keyId)) {
    throw mismatch(`the ${payloadName} record names an unknown key id`);
  }
  if (keyId !== recipient.keyId) {
    throw mismatch(`the ${payloadName} record is sealed to a key other than the one given`);
  }
  const epk = header.subarray(9, 41);
  const nonce = header.subarray(41, HEADER_BYTES);
  const bound = bindContext(payloadName, String(runId), jobId);
  try {
    const peerPublic = await globalThis.crypto.subtle.importKey(
      "raw",
      toArrayBuffer(epk),
      { name: "X25519" },
      false,
      [],
    );
    const shared = await globalThis.crypto.subtle.deriveBits(
      { name: "X25519", public: peerPublic },
      recipient.key,
      256,
    );
    const aesKey = await deriveAesKey({
      sharedBits: shared,
      epk,
      recipientRaw: recipient.raw,
      bound,
      header,
      usage: "decrypt",
    });
    const opened = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(joinBytes([header, bound])),
        tagLength: AUTH_TAG_BYTES * 8,
      },
      aesKey,
      toArrayBuffer(record.subarray(HEADER_BYTES)),
    );
    return new Uint8Array(opened);
  } catch {
    throw mismatch(
      `the ${payloadName} record does not open for this key, payload name, run and job`,
    );
  }
}
