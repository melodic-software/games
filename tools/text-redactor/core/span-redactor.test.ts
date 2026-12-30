import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { defaultPolicy, parsePolicy } from "./policy.ts";
import { compileCatalog, loadDefaultCatalog, shannonEntropy } from "./rules-catalog.ts";
import { redactText, scanText } from "./span-redactor.ts";

const SCHEMA_EXAMPLE_PATH = join(
  import.meta.dirname,
  "../schemas/examples/redactor-policy.example.json",
);

function makePrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomChars(rng: () => number, alphabet: string, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(rng() * alphabet.length)] ?? alphabet[0];
  }
  return out;
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const UPPER_ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const URL_PASS_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!_-";
const BENIGN_WORDS = [
  "build",
  "status",
  "module",
  "pipeline",
  "report",
  "config",
  "version",
  "2.4.1",
  "metric",
  "latency",
  "frame",
  "alpha",
  "beta",
  "output",
  "clean",
];

function makeSyntheticSecret(rng: () => number): {
  readonly token: string;
  readonly wrapped: string;
} {
  const kind = Math.floor(rng() * 5);
  if (kind === 0) {
    const token = ["ghp", "_", randomChars(rng, ALNUM, 36)].join("");
    return { token, wrapped: `token=${token}` };
  }
  if (kind === 1) {
    const token = ["AKIA", randomChars(rng, UPPER_ALNUM, 16)].join("");
    return { token, wrapped: `aws_id=${token}` };
  }
  if (kind === 2) {
    const body = randomChars(rng, ALNUM, 24);
    const token = [
      "-----BEGIN ",
      "RSA PRIVATE KEY-----\n",
      body,
      "\n-----END ",
      "RSA PRIVATE KEY-----",
    ].join("");
    return { token, wrapped: token };
  }
  if (kind === 3) {
    const password = randomChars(rng, URL_PASS_CHARS, 14);
    return { token: password, wrapped: `https://svc:${password}@db.example.com/app` };
  }
  const bearer = randomChars(rng, ALNUM, 28);
  return { token: bearer, wrapped: `Authorization: Bearer ${bearer}` };
}

function makeSyntheticPii(rng: () => number): string {
  const kind = Math.floor(rng() * 3);
  const name = `user${Math.floor(rng() * 900) + 100}`;
  if (kind === 0) {
    return `/${"home"}/${name}/work/file.txt`;
  }
  if (kind === 1) {
    return `/Users/${name}/Documents/notes.md`;
  }
  return `${name}@example.org`;
}

function makeMixedCorpus(rng: () => number): {
  readonly text: string;
  readonly secrets: readonly string[];
} {
  const parts: string[] = [];
  const secrets: string[] = [];
  const segments = 2 + Math.floor(rng() * 8);
  for (let i = 0; i < segments; i += 1) {
    const roll = rng();
    if (roll < 0.35) {
      const secret = makeSyntheticSecret(rng);
      secrets.push(secret.token);
      parts.push(secret.wrapped);
    } else if (roll < 0.6) {
      parts.push(makeSyntheticPii(rng));
    } else {
      parts.push(BENIGN_WORDS[Math.floor(rng() * BENIGN_WORDS.length)] ?? "clean");
    }
  }
  const separator = rng() < 0.5 ? " " : "\n";
  return { text: parts.join(separator), secrets };
}

function shrinkText(failing: string, predicate: (candidate: string) => boolean): string {
  let current = failing;
  for (let step = Math.floor(current.length / 2); step >= 1; step = Math.floor(step / 2)) {
    let shrunk = true;
    while (shrunk && current.length > step) {
      shrunk = false;
      for (let pos = 0; pos + step <= current.length; pos += step) {
        const candidate = current.slice(0, pos) + current.slice(pos + step);
        if (!predicate(candidate)) {
          current = candidate;
          shrunk = true;
          break;
        }
      }
    }
  }
  return current;
}

test("policy example schema file parses cleanly via parsePolicy", () => {
  const raw = JSON.parse(readFileSync(SCHEMA_EXAMPLE_PATH, "utf8")) as unknown;
  const parsed = parsePolicy(raw);
  assert.deepEqual(parsed, defaultPolicy());
  assert.throws(() => parsePolicy({ format: "redactor-policy", ocr: { fps: -1 } }), /ocr\.fps/);
  assert.throws(() => parsePolicy("not-an-object"), /JSON object/);
});

test("rules-catalog loads vendored MIT gitleaks catalog and gracefully skips Go-only constructs", () => {
  const catalog = loadDefaultCatalog();
  assert.ok(catalog.rules.length >= 215, `expected >= 215 rules, got ${catalog.rules.length}`);
  assert.ok(Object.keys(catalog.skipped).length <= 5);

  const custom = compileCatalog({
    source_version: "custom-test",
    rules: [
      { id: "valid-entropy", regex: "\\bTOK_[A-Za-z0-9]{16}\\b", keywords: ["tok_"], entropy: 3.2 },
      { id: "go-only-flag", regex: "(?-i)FOO_[0-9]{10}" },
      { id: "go-only-anchor", regex: "\\ASECRET_[0-9]+\\z" },
      { id: "empty-matcher", regex: "a*" },
    ],
  });
  assert.equal(custom.rules.length, 1);
  assert.ok(custom.skipped["go-only-flag"]);
  assert.ok(custom.skipped["go-only-anchor"]);
  assert.ok(custom.skipped["empty-matcher"]);

  const lowEntropy = redactText("TOK_AAAAAAAAAAAAAAAA", { catalog: custom });
  assert.equal(lowEntropy.findings.length, 0);
  const highEntropy = redactText("TOK_aB3dE6gH9jK2mN5p", { catalog: custom });
  assert.equal(highEntropy.findings.length, 1);
  assert.equal(highEntropy.redactedText, "[REDACTED:valid-entropy]");
  assert.ok(shannonEntropy("aB3dE6gH9jK2mN5p") > 3.5);

  const lowEntropyGeneric = redactText('api_key="aaaaaaaaaaaaaaaa"');
  assert.equal(lowEntropyGeneric.findings.length, 0);
  const zeroEntropyPolicy = parsePolicy({
    ...defaultPolicy(),
    secrets: { ...defaultPolicy().secrets, minEntropy: 0 },
  });
  const matchedWhenZeroEntropy = redactText('api_key="aaaaaaaaaaaaaaaa"', {
    policy: zeroEntropyPolicy,
  });
  assert.ok(matchedWhenZeroEntropy.findings.length >= 1);

  const tokenWithPlaceholderSubstr = ["ghp", "_", "xxxA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q"].join("");
  const customPlaceholderPolicy = parsePolicy({
    ...defaultPolicy(),
    placeholderTemplate: "xxx",
  });
  const redactedOverlap = redactText(`token=${tokenWithPlaceholderSubstr}`, {
    policy: customPlaceholderPolicy,
  });
  assert.ok(!redactedOverlap.redactedText.includes(tokenWithPlaceholderSubstr));
  assert.equal(redactedOverlap.redactedText, "token=xxx");
  assert.ok(redactedOverlap.findings.length >= 1);
});

test("Pass 2 PII respects policy toggles and preserves harmless identifiers by default", () => {
  const base = defaultPolicy();
  const text = [
    `path=/${"home"}/alice/src`,
    "win=C:\\Users\\bob\\notes.txt",
    "mail=alice@example.com",
    "noreply=noreply@example.com",
    "git=git@github.com:org/repo.git",
    "ip=192.168.1.42",
    "host=worker-01.internal",
  ].join("\n");

  const defaultReport = redactText(text, { policy: base });
  assert.ok(!defaultReport.redactedText.includes("alice"));
  assert.ok(!defaultReport.redactedText.includes("bob"));
  assert.ok(defaultReport.redactedText.includes("noreply@example.com"));
  assert.ok(defaultReport.redactedText.includes("git@github.com:org/repo.git"));
  assert.ok(defaultReport.redactedText.includes("192.168.1.42"));
  assert.ok(defaultReport.redactedText.includes("worker-01.internal"));

  const strictPolicy = parsePolicy({
    ...base,
    pii: { ...base.pii, privateIps: true, privateHosts: true },
  });
  const strictReport = redactText(text, { policy: strictPolicy });
  assert.ok(!strictReport.redactedText.includes("192.168.1.42"));
  assert.ok(!strictReport.redactedText.includes("worker-01.internal"));
});

test("PBT (180 seeded cases): idempotency, secret absence, span validity, and benign pass-through", () => {
  const rng = makePrng(0x5eed1234);
  const policy = defaultPolicy();

  for (let trial = 0; trial < 180; trial += 1) {
    const { text, secrets } = makeMixedCorpus(rng);
    const first = redactText(text, { policy });
    const second = redactText(first.redactedText, { policy });

    if (second.redactedText !== first.redactedText) {
      const minimal = shrinkText(text, (candidate) => {
        const once = redactText(candidate, { policy });
        return redactText(once.redactedText, { policy }).redactedText === once.redactedText;
      });
      assert.fail(
        `Idempotency violated on trial ${trial}; minimal counterexample: ${JSON.stringify(minimal)}`,
      );
    }

    const serializedFindings = JSON.stringify(first.findings);
    for (const secret of secrets) {
      assert.equal(
        first.redactedText.includes(secret),
        false,
        `Secret leaked into redactedText on trial ${trial}`,
      );
      assert.equal(
        serializedFindings.includes(secret),
        false,
        `Secret leaked into findings JSON on trial ${trial}`,
      );
    }

    let previousEnd = 0;
    for (const finding of first.findings) {
      assert.ok(finding.start >= previousEnd, `Overlapping/unsorted span on trial ${trial}`);
      assert.ok(finding.end > finding.start, `Empty span on trial ${trial}`);
      assert.ok(finding.end <= text.length, `Out-of-bounds span on trial ${trial}`);
      assert.ok(finding.line >= 1);
      assert.match(finding.fingerprint, /^[0-9a-f]{16}$/);
      previousEnd = finding.end;
    }
  }

  for (let trial = 0; trial < 50; trial += 1) {
    const count = 3 + Math.floor(rng() * 12);
    const benign = Array.from(
      { length: count },
      () => BENIGN_WORDS[Math.floor(rng() * BENIGN_WORDS.length)] ?? "clean",
    ).join(" ");
    const report = redactText(benign, { policy });
    assert.equal(report.redactedText, benign);
    assert.equal(report.findings.length, 0);
    assert.equal(scanText(benign, { policy }).length, 0);
  }
});
