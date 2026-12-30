export const PUBLIC_KEY_LINE_RE = /^x25519 ([0-9a-f]{16}) ([A-Za-z0-9+/]{43}=)$/;
export const NO_KEY_MESSAGE = "no-key: the private key is missing or malformed; no payload opened";

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const PEM_FENCE = "-----";
const PEM_LABEL = "PRIVATE KEY";
const PEM_BEGIN = `${PEM_FENCE}BEGIN ${PEM_LABEL}${PEM_FENCE}`;
const PEM_END = `${PEM_FENCE}END ${PEM_LABEL}${PEM_FENCE}`;

export class SealError extends Error {}
export class OpenError extends Error {}

export interface PublicKeyBundle {
  readonly keyId: string;
  readonly raw: Uint8Array;
  readonly key: CryptoKey;
}

export interface PrivateKeyBundle {
  readonly keyId: string;
  readonly raw: Uint8Array;
  readonly key: CryptoKey;
}

export interface GeneratedKeyPair {
  readonly keyId: string;
  readonly publicLine: string;
  readonly privateBase64: string;
  readonly privatePem: string;
  readonly privateJwk: JsonWebKey;
}

export const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
};

export function joinBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

const toBase64 = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
const fromBase64 = (encoded: string): Uint8Array =>
  Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
const fromBase64Url = (encoded: string): Uint8Array => {
  const pad = "=".repeat((4 - (encoded.length % 4)) % 4);
  return fromBase64(`${encoded}${pad}`.replaceAll("-", "+").replaceAll("_", "/"));
};
export const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const fromHex = (hex: string): Uint8Array =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );

export async function keyIdOf(rawPublicKey: Uint8Array): Promise<string> {
  const digest = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", toArrayBuffer(rawPublicKey)),
  );
  return toHex(digest.subarray(0, 8));
}

export async function parsePublicKey(text: string): Promise<PublicKeyBundle> {
  const match = PUBLIC_KEY_LINE_RE.exec(String(text).trim());
  const raw = match?.[2] ? fromBase64(match[2]) : undefined;
  if (!match || !raw || raw.byteLength !== 32 || (await keyIdOf(raw)) !== match[1]) {
    throw new SealError("the public key holds no x25519 key line with a matching key id");
  }
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    toArrayBuffer(raw),
    { name: "X25519" },
    true,
    [],
  );
  return { keyId: match[1], raw, key };
}

async function importPrivateCryptoKey(trimmed: string): Promise<CryptoKey> {
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as JsonWebKey;
    if (parsed.kty !== "OKP" || parsed.crv !== "X25519" || typeof parsed.d !== "string") {
      throw new OpenError(NO_KEY_MESSAGE);
    }
    return globalThis.crypto.subtle.importKey("jwk", parsed, { name: "X25519" }, true, [
      "deriveBits",
    ]);
  }
  const body =
    trimmed.includes(PEM_BEGIN) && trimmed.includes(PEM_END)
      ? trimmed
          .slice(trimmed.indexOf(PEM_BEGIN) + PEM_BEGIN.length, trimmed.indexOf(PEM_END))
          .replace(/\s+/g, "")
      : trimmed;
  if (body === "" || !BASE64_RE.test(body)) {
    throw new OpenError(NO_KEY_MESSAGE);
  }
  return globalThis.crypto.subtle.importKey(
    "pkcs8",
    toArrayBuffer(fromBase64(body)),
    { name: "X25519" },
    true,
    ["deriveBits"],
  );
}

export async function parsePrivateKey(text: string | undefined): Promise<PrivateKeyBundle> {
  const trimmed = String(text ?? "").trim();
  if (trimmed === "") {
    throw new OpenError(NO_KEY_MESSAGE);
  }
  try {
    const key = await importPrivateCryptoKey(trimmed);
    const exported = await globalThis.crypto.subtle.exportKey("jwk", key);
    if (typeof exported.x !== "string") {
      throw new OpenError(NO_KEY_MESSAGE);
    }
    const raw = fromBase64Url(exported.x);
    if (raw.byteLength !== 32) {
      throw new OpenError(NO_KEY_MESSAGE);
    }
    return { key, raw, keyId: await keyIdOf(raw) };
  } catch (error) {
    throw error instanceof OpenError ? error : new OpenError(NO_KEY_MESSAGE);
  }
}

export async function generateKeyPair(): Promise<GeneratedKeyPair> {
  const pair = (await globalThis.crypto.subtle.generateKey({ name: "X25519" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await globalThis.crypto.subtle.exportKey("raw", pair.publicKey));
  const pkcs8 = new Uint8Array(await globalThis.crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const privateJwk = await globalThis.crypto.subtle.exportKey("jwk", pair.privateKey);
  const keyId = await keyIdOf(raw);
  const privateBase64 = toBase64(pkcs8);
  const wrapped = privateBase64.match(/.{1,64}/g)?.join("\n") ?? privateBase64;
  return {
    keyId,
    publicLine: `x25519 ${keyId} ${toBase64(raw)}\n`,
    privateBase64,
    privatePem: `${PEM_BEGIN}\n${wrapped}\n${PEM_END}\n`,
    privateJwk,
  };
}
