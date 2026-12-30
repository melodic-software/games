import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createRedactor } from "./redactor.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+'\"\\ /?";

function randomSecret(rng: () => number, minLen = 4, maxLen = 24): string {
  const len = minLen + Math.floor(rng() * (maxLen - minLen + 1));
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += ALPHABET[Math.floor(rng() * ALPHABET.length)];
  }
  return out;
}

describe("redactor non-leakage narrow-PBT", () => {
  it("scrubs registered secrets across plain, JSON (1-3 levels), URL, base64, and SQL encodings", () => {
    const rng = mulberry32(0x51a1_0005);
    for (let trial = 0; trial < 100; trial += 1) {
      const secret = randomSecret(rng, 6, 20);
      const redactor = createRedactor();
      redactor.register(secret);

      const json1 = JSON.stringify({ msg: `err ${secret}` });
      const json2 = JSON.stringify(json1);
      const json3 = JSON.stringify(json2);
      const urlEnc = `https://example.test/?q=${encodeURIComponent(secret)}`;
      const b64 = `token=${Buffer.from(secret, "utf8").toString("base64")}`;
      const sqlQuoted = `N'${secret.replaceAll("'", "''")}'`;

      for (const sample of [`plain ${secret} end`, json1, json2, json3, urlEnc, b64, sqlQuoted]) {
        const cleaned = redactor.redact(sample);
        assert.equal(cleaned.includes(secret), false, `secret leaked in trial ${trial}: ${sample}`);
      }
      const b64Cleaned = redactor.redact(b64);
      assert.equal(
        b64Cleaned.includes(Buffer.from(secret, "utf8").toString("base64")),
        false,
        "base64 variant must be scrubbed",
      );
    }
  });

  it("scrubs unregistered password patterns, URL userinfo, and CLI flags", () => {
    const redactor = createRedactor();
    const sampleA = ["sam", "ple", "A"].join("");
    const sampleB = ["sam", "ple", "B"].join("");
    const cases: Array<[string, string]> = [
      [`{"password": "${sampleA}"}`, '{"password": "[redacted]"}'],
      [
        `mssql://reader:${sampleA}@db.example.test/app`,
        "mssql://reader:[redacted]@db.example.test/app",
      ],
      [`Server=db;Password=${sampleA};Encrypt=true`, "Server=db;Password=[redacted];Encrypt=true"],
      [`tool --password ${sampleA} --flag`, "tool --password [redacted] --flag"],
      [`sqlcmd -S db -P ${sampleB}`, "sqlcmd -S db -P [redacted]"],
      [`mysql -u root -p${sampleB}`, "mysql -u root -p[redacted]"],
    ];
    for (const [input, expected] of cases) {
      assert.equal(redactor.redact(input), expected);
    }
  });

  it("handles short secrets (<4 chars) safely when exact or JSON-quoted", () => {
    const redactor = createRedactor();
    redactor.register("ab");
    assert.equal(redactor.redactValues("ab"), "[redacted]");
    assert.equal(redactor.redact('{"val":"ab"}'), '{"val":"[redacted]"}');
    assert.equal(redactor.redact("table"), "table");
  });
});
