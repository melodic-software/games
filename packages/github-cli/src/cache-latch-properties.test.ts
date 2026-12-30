import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { describe, it } from "node:test";

import { createFileCooldownLatch } from "./cooldown-latch.ts";
import {
  buildConditionalHeaders,
  createDiskEtagCache,
  etagCacheFileName,
  resolveConditionalResponse,
} from "./etag-cache.ts";
import { classifyEventListenFallback } from "./event-fallback.ts";

interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  string(maxLen: number, alphabet: string): string;
}

function createSeededRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    pick(items) {
      const value = items[Math.floor(next() * items.length)];
      if (value === undefined) {
        throw new Error("Empty collection in RNG pick.");
      }
      return value;
    },
    string(maxLen, alphabet) {
      const len = Math.floor(next() * (maxLen + 1));
      let out = "";
      for (let i = 0; i < len; i += 1) {
        out += alphabet[Math.floor(next() * alphabet.length)] ?? "";
      }
      return out;
    },
  };
}

function shrinkString(value: string): readonly string[] {
  if (value.length <= 1) {
    return value.length === 1 ? [""] : [];
  }
  const half = Math.floor(value.length / 2);
  return [value.slice(0, half), value.slice(half), value.slice(1), value.slice(0, -1)];
}

function shrinkNumber(value: number): readonly number[] {
  if (value === 0) {
    return [];
  }
  const towardZero = value > 0 ? Math.floor(value / 2) : Math.ceil(value / 2);
  return [0, towardZero, value - Math.sign(value)];
}

async function shrinkCounterexample<T>(
  initial: T,
  initialError: unknown,
  shrink: (value: T) => readonly T[],
  property: (value: T) => Promise<void> | void,
): Promise<{ readonly minimal: T; readonly error: unknown }> {
  let minimal = initial;
  let error = initialError;
  for (;;) {
    let nextFailure: { readonly value: T; readonly error: unknown } | undefined;
    for (const candidate of shrink(minimal)) {
      try {
        await property(candidate);
      } catch (candidateError) {
        nextFailure = { value: candidate, error: candidateError };
        break;
      }
    }
    if (nextFailure === undefined) {
      return { minimal, error };
    }
    minimal = nextFailure.value;
    error = nextFailure.error;
  }
}

async function forAll<T>(
  seed: number,
  trials: number,
  generate: (rng: Rng) => T,
  shrink: (value: T) => readonly T[],
  property: (value: T) => Promise<void> | void,
): Promise<void> {
  const rng = createSeededRng(seed);
  for (let trial = 0; trial < trials; trial += 1) {
    const sample = generate(rng);
    try {
      await property(sample);
    } catch (firstError) {
      const { minimal, error } = await shrinkCounterexample(sample, firstError, shrink, property);
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Property failed (seed=${seed}, trial=${trial}) minimal=${JSON.stringify(minimal)}: ${detail}`,
        { cause: error },
      );
    }
  }
}

const KEY_ALPHABET = "abcXYZ019/\\._-:?=&%#\0 \u00e9";
const ETAG_ALPHABET = 'abcdef0123456789"W/-_';
const BODY_ALPHABET = 'abcXYZ019{}[]:," \n\t\u2603';

describe("ETag cache properties", () => {
  it("round-trips arbitrary keys, ETags, and payloads while confining filenames inside cacheDir", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-etag-pbt-"));
    try {
      const cache = createDiskEtagCache({ cacheDir: dir, maxEntries: 128, maxEntryBytes: 16_384 });
      await forAll(
        0x1a2b3c4d,
        60,
        (rng) => ({
          key: rng.pick([
            "../../etc/passwd",
            `..\\..\\secret\\${rng.string(16, KEY_ALPHABET)}`,
            `/repos/acme/${rng.string(32, KEY_ALPHABET)}`,
          ]),
          etag: `${rng.pick(['W/"', '"'])}${rng.string(20, ETAG_ALPHABET)}x"`,
          body: rng.string(200, BODY_ALPHABET),
          storedAtMs: rng.int(1, 2_000_000_000),
          echoEtag: rng.pick([true, false]),
        }),
        (s) => [
          ...shrinkString(s.key).map((key) => ({ ...s, key })),
          ...shrinkString(s.body).map((body) => ({ ...s, body })),
        ],
        async (sample) => {
          const fileName = etagCacheFileName(sample.key);
          assert.match(fileName, /^[0-9a-f]{64}\.json$/);
          const resolved = resolve(dir, fileName);
          assert.equal(resolved.startsWith(`${resolve(dir)}${sep}`), true);

          await cache.set(sample.key, {
            etag: sample.etag,
            body: sample.body,
            storedAtMs: sample.storedAtMs,
          });
          const loaded = await cache.get(sample.key);
          assert.deepEqual(loaded, {
            etag: sample.etag,
            body: sample.body,
            storedAtMs: sample.storedAtMs,
          });

          if (process.platform !== "win32") {
            const info = await stat(resolved);
            assert.equal(info.mode & 0o777, 0o600);
          }

          const condHeaders = buildConditionalHeaders(loaded);
          assert.deepEqual(condHeaders, { "If-None-Match": sample.etag });

          const nextHeaders = sample.echoEtag ? new Map([["etag", sample.etag]]) : new Map();
          const resolution = resolveConditionalResponse(
            304,
            nextHeaders,
            "ignored-304-body",
            loaded,
            sample.storedAtMs + 50,
          );
          assert.equal(resolution.outcome, "not-modified");
          assert.equal(resolution.fromCache, true);
          assert.equal(resolution.body, sample.body);
          assert.equal(resolution.etag, sample.etag);
        },
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("skips oversized entries safely, enforces maxEntries, and recovers from corrupt files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-etag-bounds-"));
    try {
      const cache = createDiskEtagCache({ cacheDir: dir, maxEntries: 5, maxEntryBytes: 120 });
      await forAll(
        0x55aa1234,
        35,
        (rng) => ({
          key: `k-${rng.int(0, 15)}`,
          bodyLen: rng.int(1, 260),
        }),
        (s) => shrinkNumber(s.bodyLen).map((bodyLen) => ({ ...s, bodyLen: Math.max(1, bodyLen) })),
        async (sample) => {
          const body = "x".repeat(sample.bodyLen);
          const entry = { etag: '"v1"', body, storedAtMs: 1_000 };
          const serializedBytes = Buffer.byteLength(JSON.stringify(entry), "utf8");
          await cache.set(sample.key, entry);

          const loaded = await cache.get(sample.key);
          if (serializedBytes > 120) {
            assert.equal(loaded, undefined);
          } else {
            assert.deepEqual(loaded, entry);
          }
          const files = (await readdir(dir)).filter((name) => name.endsWith(".json"));
          assert.ok(files.length <= 5, `expected <= 5 entries, got ${files.length}`);
        },
      );

      const corruptKey = "corrupt-key";
      await writeFile(join(dir, etagCacheFileName(corruptKey)), "{not valid json", "utf8");
      assert.equal(await cache.get(corruptKey), undefined);

      const unrelatedFile = join(dir, "cooldown-latch.json");
      await writeFile(unrelatedFile, '{"keep":true}', "utf8");
      for (let i = 0; i < 8; i += 1) {
        await cache.set(`evict-${i}`, { etag: `"e-${i}"`, body: "ok", storedAtMs: 1_000 + i });
      }
      const remaining = await readdir(dir);
      assert.ok(remaining.includes("cooldown-latch.json"), "unrelated .json must survive eviction");
      const hashedEntries = remaining.filter((name) => /^[0-9a-f]{64}\.json$/.test(name));
      assert.ok(
        hashedEntries.length <= 5,
        `expected <= 5 hashed entries, got ${hashedEntries.length}`,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("cooldown latch properties", () => {
  it("preserves monotonicity, clamps far-future timestamps to maxCooldownMs, and expires at untilMs", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-latch-pbt-"));
    try {
      const maxCooldownMs = 300_000;
      const filePath = join(dir, "latch.json");
      const latch = createFileCooldownLatch({ filePath, maxCooldownMs });

      await forAll(
        0x9e3779b9,
        60,
        (rng) => ({
          nowMs: rng.int(1_000_000, 10_000_000),
          firstDeltaMs: rng.pick([
            rng.int(-5_000, 600_000),
            maxCooldownMs * 100,
            Number.MAX_SAFE_INTEGER - 20_000_000,
          ]),
          secondDeltaMs: rng.pick([rng.int(-5_000, 600_000), maxCooldownMs * 50]),
          extraPastMs: rng.int(0, 50_000),
        }),
        (s) => [
          ...shrinkNumber(s.firstDeltaMs).map((firstDeltaMs) => ({ ...s, firstDeltaMs })),
          ...shrinkNumber(s.secondDeltaMs).map((secondDeltaMs) => ({ ...s, secondDeltaMs })),
        ],
        async (sample) => {
          await latch.clear();
          const firstTarget = sample.nowMs + sample.firstDeltaMs;
          const secondTarget = sample.nowMs + sample.secondDeltaMs;

          const first = await latch.recordLimit(firstTarget, "first", sample.nowMs);
          if (sample.firstDeltaMs <= 0) {
            assert.equal(first, undefined);
          } else {
            assert.ok(first !== undefined);
            assert.equal(first.untilMs, Math.min(firstTarget, sample.nowMs + maxCooldownMs));
            assert.ok(first.untilMs <= sample.nowMs + maxCooldownMs);
          }

          const second = await latch.recordLimit(secondTarget, "second", sample.nowMs);
          const expectedUntil = Math.max(
            sample.firstDeltaMs > 0 ? Math.min(firstTarget, sample.nowMs + maxCooldownMs) : 0,
            sample.secondDeltaMs > 0 ? Math.min(secondTarget, sample.nowMs + maxCooldownMs) : 0,
          );
          if (expectedUntil === 0) {
            assert.equal(second, undefined);
            assert.equal(await latch.readActive(sample.nowMs), undefined);
          } else {
            assert.ok(second !== undefined);
            assert.equal(second.untilMs, expectedUntil);
            assert.ok(second.untilMs <= sample.nowMs + maxCooldownMs);
            if (first !== undefined) {
              assert.ok(second.untilMs >= first.untilMs);
            }
            const activeBefore = await latch.readActive(expectedUntil - 1);
            assert.ok(activeBefore !== undefined);
            assert.equal(activeBefore.untilMs, expectedUntil);
            assert.equal(await latch.readActive(expectedUntil), undefined);
            assert.equal(await latch.readActive(expectedUntil + sample.extraPastMs), undefined);
          }
        },
      );

      await writeFile(filePath, "corrupted-json{{{", "utf8");
      assert.equal(await latch.readActive(5_000_000), undefined);

      await writeFile(
        filePath,
        JSON.stringify({ untilMs: 9_999_999_999_999, reason: "poison", recordedAtMs: 5_000_000 }),
        "utf8",
      );
      const bounded = await latch.readActive(5_100_000);
      assert.equal(bounded?.untilMs, 5_000_000 + maxCooldownMs);
      assert.equal(await latch.readActive(5_000_000 + maxCooldownMs), undefined);

      await writeFile(
        filePath,
        JSON.stringify({
          untilMs: 5_000_000 + maxCooldownMs * 10,
          reason: "future-clock",
          recordedAtMs: 5_000_000 + maxCooldownMs * 5,
        }),
        "utf8",
      );
      assert.equal(await latch.readActive(5_000_000), undefined);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("event fallback classification properties", () => {
  it("deterministically classifies capability-unavailable errors vs transient failures", async () => {
    const unavailableCases = [
      { kind: "subscription-limit", token: "ErrSubscriptionLimit: too many subscriptions" },
      { kind: "unsupported-subcommand", token: 'unknown command "event" for "gh"' },
      { kind: "preview-unavailable", token: "Event streams feature is in waitlist preview" },
      { kind: "http-forbidden", token: "gh: HTTP 403 Forbidden" },
      { kind: "http-not-found", token: "gh: HTTP 404 Not Found" },
    ] as const;

    const transientCases = [
      "dial tcp 140.82.112.6:443: i/o timeout",
      "read tcp: connection reset by peer",
      "context deadline exceeded",
      "HTTP 502 Bad Gateway",
      "HTTP 503 Service Unavailable",
      "unexpected EOF",
    ] as const;

    await forAll(
      0xdeadbeef,
      80,
      (rng) => ({
        isUnavailable: rng.pick([true, false]),
        caseIndex: rng.int(0, unavailableCases.length - 1),
        transientIndex: rng.int(0, transientCases.length - 1),
        prefix: rng.string(12, "abc123 :-\n\t"),
        suffix: rng.string(12, "xyz789 .!"),
        exitCode: rng.pick([1, 2, 4, 127]),
      }),
      (s) => [
        ...shrinkString(s.prefix).map((prefix) => ({ ...s, prefix })),
        ...shrinkString(s.suffix).map((suffix) => ({ ...s, suffix })),
      ],
      (sample) => {
        if (sample.isUnavailable) {
          const picked = unavailableCases[sample.caseIndex];
          assert.ok(picked);
          const stderr = `${sample.prefix} ${picked.token} ${sample.suffix}`;
          const first = classifyEventListenFallback(stderr, sample.exitCode);
          const second = classifyEventListenFallback(stderr, sample.exitCode);
          assert.deepEqual(first, second);
          assert.equal(first.fallback, true);
          assert.equal(first.kind, picked.kind);
          assert.equal(first.advisory.code, "preferred_unavailable");
          assert.equal(first.advisory.preferred, "gh event listen");
          assert.equal(first.advisory.fallback, "etag-304-polling");
          assert.match(first.advisory.installHint, /^Install:/);
          assert.ok(first.advisory.tradeOff.length > 0);
        } else {
          const msg = transientCases[sample.transientIndex] ?? "i/o timeout";
          const stderr = `${sample.prefix} ${msg} ${sample.suffix}`;
          const res = classifyEventListenFallback(stderr, sample.exitCode);
          assert.equal(res.fallback, false);
          assert.equal(res.kind, "transient");
          assert.equal(res.advisory, undefined);
        }

        assert.equal(classifyEventListenFallback("HTTP 404 Not Found", 0).fallback, false);
        assert.equal(classifyEventListenFallback("HTTP 404 Not Found", 8).fallback, false);
        assert.equal(
          classifyEventListenFallback("HTTP 403: preview API rate limit exceeded", 1).fallback,
          false,
        );
      },
    );
  });
});
