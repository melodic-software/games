import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hasDangerousGitConfigContent, sanitizeCrossUserGitConfig } from "./git-config-policy.ts";
import {
  ALLOWED_BRANCH_KEYS,
  ALLOWED_CORE_KEYS,
  ALLOWED_REMOTE_KEYS,
  DANGEROUS_KEYS,
  DANGEROUS_SECTIONS,
} from "./git-policy-constants.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

function buildRandomCleanConfig(rng: () => number): string {
  const lines: string[] = ["[core]"];
  const coreCount = 1 + Math.floor(rng() * 4);
  for (let i = 0; i < coreCount; i += 1) {
    const key = pick(rng, ALLOWED_CORE_KEYS);
    const val = pick(rng, ["true", "false", "0", "1", "input", "lf"]);
    lines.push(`\t${key} = ${val}`);
  }
  if (rng() > 0.4) {
    lines.push("[extensions]");
    lines.push(`\tobjectformat = ${pick(rng, ["sha1", "sha256", '"sha1"', '"sha256"'])}`);
    lines.push(`\trefstorage = ${pick(rng, ["files", "reftable", '"files"', '"reftable"'])}`);
    lines.push(`\tworktreeConfig = ${pick(rng, ["true", "false", "1", "0", '"true"'])}`);
  }
  lines.push(`[remote "${pick(rng, ["origin", "upstream", "mirror-1"])}"]`);
  lines.push(`\t${pick(rng, ALLOWED_REMOTE_KEYS)} = https://example.test/acme/demo.git`);
  lines.push(`[branch "${pick(rng, ["main", "feat/demo", "topic]test"])}"]`);
  lines.push(`\t${pick(rng, ALLOWED_BRANCH_KEYS)} = refs/heads/main`);
  if (rng() > 0.5) {
    lines.push("[user]\n\tname = Synthetic User\n\temail = synthetic@example.test");
  }
  return `${lines.join("\n")}\n`;
}

const ALLOWED_HEADERS = [
  "[core]",
  "[extensions]",
  '[remote "origin"]',
  '[branch "main"]',
  "[user]",
] as const;

function injectDangerousPayload(rng: () => number, base: string, kind: number): string {
  switch (kind) {
    case 0: {
      const sec = pick(rng, DANGEROUS_SECTIONS);
      const header = rng() > 0.5 ? `[${sec}]` : `[${sec} "evil"]`;
      return `${base}${header}\n\tvalue = bad\n`;
    }
    case 1:
      return `${base}${rng() > 0.5 ? '[lfs.extension "x"]' : '[lfs "extension.x"]'}\n\turl = x\n`;
    case 2: {
      const key = pick(rng, DANGEROUS_KEYS);
      const prefix = rng() > 0.5 ? "" : "sub.";
      return `${base}${pick(rng, ALLOWED_HEADERS)}\n\t${prefix}${key} = evil\n`;
    }
    case 3:
      return `${base}[core]\n\tbare = false\0\n`;
    case 4:
      return `${base}${pick(rng, ["[core]\n\tbare = \\\nfalse", "[core]\n\tfsmon\\\nitor = evil", "# note\\\n[include]\n\tpath = /srv/evil"])}\n`;
    default: {
      const sec = pick(rng, DANGEROUS_SECTIONS);
      return `${base}[core] [${sec}]\n\tpath = /srv/evil\n`;
    }
  }
}

describe("git-config-policy Narrow-PBT", () => {
  it("always rejects configs with randomly injected dangerous sections, keys, NULs, continuations, or inline headers", () => {
    const rng = mulberry32(0x517cc1b7);

    for (let trial = 0; trial < 200; trial += 1) {
      const mutated = injectDangerousPayload(rng, buildRandomCleanConfig(rng), trial % 6);
      assert.equal(sanitizeCrossUserGitConfig(mutated), undefined, `trial ${trial} should reject`);
      assert.equal(hasDangerousGitConfigContent(mutated), true, `trial ${trial} should be flagged`);
    }
  });

  it("is idempotent on clean allowlisted configs and emits only allowlisted sections and keys", () => {
    const rng = mulberry32(0x1234abcd);
    const allowedAll = new Set<string>([
      ...ALLOWED_CORE_KEYS,
      "objectformat",
      "refstorage",
      "worktreeconfig",
      ...ALLOWED_REMOTE_KEYS,
      ...ALLOWED_BRANCH_KEYS,
    ]);

    for (let trial = 0; trial < 150; trial += 1) {
      const clean = buildRandomCleanConfig(rng);
      const once = sanitizeCrossUserGitConfig(clean);
      assert.ok(once !== undefined, `trial ${trial} should sanitize cleanly`);
      assert.equal(hasDangerousGitConfigContent(clean), false);
      assert.equal(sanitizeCrossUserGitConfig(once), once, `trial ${trial} must be idempotent`);

      for (const rawLine of once.split("\n")) {
        const line = rawLine.trim();
        if (line === "") {
          continue;
        }
        if (line.startsWith("[")) {
          assert.match(line, /^\[(core|extensions|remote "[^"]+"|branch "[^"]+")\]$/i);
        } else {
          const key = (line.split("=", 1)[0] ?? "").trim().toLowerCase();
          assert.ok(allowedAll.has(key), `unexpected emitted key "${key}"`);
        }
      }
    }
  });
});
