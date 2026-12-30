import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { createAcquiredEnvelope, createFailedEnvelope, validateEnvelope } from "./envelope.ts";
import { defaultPolicy, parsePolicy } from "./policy.ts";

const SCHEMAS_DIR = join(import.meta.dirname, "../schemas/examples");

test("schema examples validate cleanly against domain parsers", () => {
  const envelopeExample = JSON.parse(
    readFileSync(join(SCHEMAS_DIR, "envelope.example.json"), "utf8"),
  );
  const validated = validateEnvelope(envelopeExample);
  assert.equal(validated.ok, true);

  const policyExample = JSON.parse(readFileSync(join(SCHEMAS_DIR, "policy.example.json"), "utf8"));
  const policy = parsePolicy(policyExample);
  assert.deepEqual(policy, defaultPolicy());
});

test("validateEnvelope accepts all four discriminated states", () => {
  const acquired = createAcquiredEnvelope({
    sourceUrl: "https://example.invalid/v/1",
    sourceId: "vid1",
    acquiredAt: "2026-01-01T00:00:00.000Z",
    mediaKind: "audio",
    transcriptSource: "none",
    mediaPath: "audio.m4a",
    metadata: { title: "Demo", channel: "Chan", durationSec: 42 },
  });
  assert.equal(validateEnvelope(acquired).ok, true);

  const pending = {
    format: "envelope",
    version: 1,
    status: "captions_pending",
    sourceUrl: "https://example.invalid/v/2",
    sourceId: "vid2",
    acquiredAt: "2026-01-01T00:00:00.000Z",
    nextCheckAt: "2026-01-01T01:00:00.000Z",
    deadlineAt: "2026-01-02T00:00:00.000Z",
    reason: "live stream captions not published yet",
    advisories: [],
  };
  assert.equal(validateEnvelope(pending).ok, true);

  const degraded = {
    format: "envelope",
    version: 1,
    status: "degraded",
    sourceUrl: "https://example.invalid/v/3",
    sourceId: "vid3",
    acquiredAt: "2026-01-01T00:00:00.000Z",
    reason: "preferred ASR missing",
    fallbackUsed: "faster-whisper",
    advisories: [
      {
        code: "preferred_unavailable",
        preferred: "VibeVoice",
        fallback: "faster-whisper",
        tradeOff: "no diarization",
        installHint: "uv pip install transformers[torch]",
        reason: "no GPU",
      },
    ],
  };
  assert.equal(validateEnvelope(degraded).ok, true);

  const failed = createFailedEnvelope({
    sourceUrl: "https://example.invalid/v/4",
    sourceId: "vid4",
    acquiredAt: "2026-01-01T00:00:00.000Z",
    errorCode: "rate_limited",
    message: "HTTP 429",
    retryable: true,
  });
  assert.equal(validateEnvelope(failed).ok, true);
});

test("validateEnvelope rejects invalid states and missing required fields", () => {
  assert.throws(() =>
    createAcquiredEnvelope({
      sourceUrl: "https://example.invalid/v/1",
      sourceId: "vid1",
      acquiredAt: "2026-01-01T00:00:00.000Z",
      mediaKind: "av",
      transcriptSource: "none",
      metadata: { title: "Demo", channel: "Chan", durationSec: 10 },
    }),
  );

  const badAcquired = validateEnvelope({
    format: "envelope",
    version: 1,
    status: "acquired",
    sourceUrl: "https://example.invalid/v/1",
    sourceId: "vid1",
    acquiredAt: "2026-01-01T00:00:00.000Z",
    mediaKind: "av",
    transcriptSource: "none",
    metadata: { title: "Demo", channel: "Chan", durationSec: -5 },
    advisories: [],
  });
  assert.equal(badAcquired.ok, false);
  if (!badAcquired.ok) {
    assert.ok(badAcquired.errors.some((e) => e.includes("mediaPath or captionPath")));
    assert.ok(badAcquired.errors.some((e) => e.includes("durationSec")));
  }
});

test("parsePolicy rejects out-of-bounds and malformed overrides", () => {
  assert.throws(() => parsePolicy({ concurrency: { maxAcquireSlots: 9 } }), /maxAcquireSlots/);
  assert.throws(
    () => parsePolicy({ asr: { preferenceOrder: ["vibevoice", "vibevoice"] } }),
    /duplicate/,
  );
  assert.throws(() => parsePolicy({ asr: { preferenceOrder: ["bogus"] } }), /invalid/);
  assert.throws(() => parsePolicy({ frames: { contactSheetTile: "0x4" } }), /WxH/);
  assert.throws(() => parsePolicy({ frames: { sceneThreshold: 0 } }), /sceneThreshold/);

  const custom = parsePolicy({ concurrency: { maxAcquireSlots: 2 }, queue: { staleDays: 14 } });
  assert.equal(custom.concurrency.maxAcquireSlots, 2);
  assert.equal(custom.queue.staleDays, 14);
});
