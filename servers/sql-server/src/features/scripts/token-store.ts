import { createHash, randomBytes } from "node:crypto";

const BINDING_FIELDS = Object.freeze([
  "digest",
  "environment",
  "database",
  "serverIdentity",
  "principalKey",
  "configFingerprint",
] as const);

type ScriptBindingField = (typeof BINDING_FIELDS)[number];

export interface ScriptTokenBinding {
  readonly digest: string;
  readonly environment: string;
  readonly database: string;
  readonly serverIdentity: string;
  readonly principalKey: string;
  readonly configFingerprint: string;
}

type CompleteTokenResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly kind: "unknown" | "expired" | "reused" | "already-completed" };

type RedeemTokenResult<TSignature extends object = Record<string, unknown>> =
  | { readonly ok: true; readonly signature: TSignature }
  | { readonly ok: false; readonly kind: "unknown" | "expired" | "reused" | "incomplete" }
  | { readonly ok: false; readonly kind: "mismatch"; readonly field: ScriptBindingField };

export interface ScriptTokenStore<TSignature extends object = Record<string, unknown>> {
  issue(binding: ScriptTokenBinding): { readonly token: string; readonly expiresAt: number };
  complete(token: string, signature: TSignature): CompleteTokenResult;
  redeem(token: string, binding: ScriptTokenBinding): RedeemTokenResult<TSignature>;
}

interface StoredTokenEntry<TSignature extends object> {
  readonly binding: ScriptTokenBinding;
  readonly expiresAt: number;
  consumed: boolean;
  signature: TSignature | undefined;
}

export function scriptDigest(text: unknown): string {
  if (typeof text !== "string") {
    throw new TypeError("scriptDigest needs the script text as a string");
  }
  if (!text.isWellFormed()) {
    throw new TypeError("scriptDigest needs text that has a UTF-8 form");
  }
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function checkBinding(binding: unknown): ScriptTokenBinding {
  if (binding === null || typeof binding !== "object") {
    throw new TypeError("a script binding must be an object");
  }
  const record = binding as Record<string, unknown>;
  for (const field of BINDING_FIELDS) {
    const value = record[field];
    if (typeof value !== "string" || value === "") {
      throw new TypeError(`script binding field ${field} must be a non-empty string`);
    }
  }
  return binding as ScriptTokenBinding;
}

export function createTokenStore<TSignature extends object = Record<string, unknown>>(options?: {
  readonly monotonicNow?: () => number;
  readonly lifetimeMs?: number;
}): ScriptTokenStore<TSignature> {
  const { monotonicNow, lifetimeMs } = options ?? {};
  if (typeof monotonicNow !== "function") {
    throw new TypeError("createTokenStore needs monotonicNow as a function");
  }
  if (typeof lifetimeMs !== "number" || !Number.isSafeInteger(lifetimeMs) || lifetimeMs <= 0) {
    throw new TypeError("createTokenStore needs lifetimeMs as a positive integer");
  }
  const entries = new Map<string, StoredTokenEntry<TSignature>>();

  const prune = (now: number): void => {
    for (const [token, entry] of entries) {
      if (now >= entry.expiresAt) {
        entries.delete(token);
      }
    }
  };

  const live = (
    token: unknown,
  ):
    | { readonly entry: StoredTokenEntry<TSignature>; readonly refusal: undefined }
    | {
        readonly entry: undefined;
        readonly refusal: { readonly ok: false; readonly kind: "unknown" | "expired" | "reused" };
      } => {
    const entry = typeof token === "string" ? entries.get(token) : undefined;
    if (entry === undefined) {
      return { entry: undefined, refusal: { ok: false, kind: "unknown" } };
    }
    if (monotonicNow() >= entry.expiresAt) {
      entries.delete(token as string);
      return { entry: undefined, refusal: { ok: false, kind: "expired" } };
    }
    if (entry.consumed) {
      return { entry: undefined, refusal: { ok: false, kind: "reused" } };
    }
    return { entry, refusal: undefined };
  };

  return {
    issue(binding) {
      const { digest, environment, database, serverIdentity, principalKey, configFingerprint } =
        checkBinding(binding);
      const now = monotonicNow();
      prune(now);
      const token = randomBytes(16).toString("base64url");
      const expiresAt = now + lifetimeMs;
      entries.set(token, {
        binding: { digest, environment, database, serverIdentity, principalKey, configFingerprint },
        expiresAt,
        consumed: false,
        signature: undefined,
      });
      return { token, expiresAt };
    },

    complete(token, signature) {
      if (signature === null || typeof signature !== "object") {
        throw new TypeError("complete needs the dry-run signature as an object");
      }
      const { entry, refusal } = live(token);
      if (refusal !== undefined) {
        return refusal;
      }
      if (entry.signature !== undefined) {
        return { ok: false, kind: "already-completed" };
      }
      entry.signature = structuredClone(signature);
      return { ok: true };
    },

    redeem(token, binding) {
      const checked = checkBinding(binding);
      const { entry, refusal } = live(token);
      if (refusal !== undefined) {
        return refusal;
      }
      entry.consumed = true;
      if (entry.signature === undefined) {
        return { ok: false, kind: "incomplete" };
      }
      const field = BINDING_FIELDS.find((name) => entry.binding[name] !== checked[name]);
      return field === undefined
        ? { ok: true, signature: structuredClone(entry.signature) }
        : { ok: false, kind: "mismatch", field };
    },
  };
}
