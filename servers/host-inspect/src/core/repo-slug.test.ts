import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deriveRepoSlugFromRemoteUrl, isValidRepoSlug, parseRepoSlugOrUrl } from "./repo-slug.ts";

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

const SCHEMES = ["https", "http", "ssh", "git"] as const;
const HOSTS = ["github.com", "git.example.test", "gitlab.internal.test"] as const;
const OWNERS = ["acme", "org_1", "team.alpha", "group2"] as const;
const REPOS = ["widget", "demo-app", ".github", "service.v2"] as const;

function buildRandomRemoteUrl(
  rng: () => number,
  trial: number,
  owner: string,
  repo: string,
): { readonly url: string; readonly secretUser: string; readonly secretPass: string } {
  const secretUser = `user${trial}`;
  const secretPass = `tok${trial}secret`;
  const host = pick(rng, HOSTS);
  const gitSuffix = rng() > 0.5 ? ".git" : "";
  const trailSlash = rng() > 0.5 ? "/" : "";
  const nestedPrefix = rng() > 0.6 ? `group-${trial % 5}/` : "";
  if (rng() < 0.25) {
    return {
      url: `${secretUser}@${host}:${nestedPrefix}${owner}/${repo}${gitSuffix}${trailSlash}`,
      secretUser,
      secretPass,
    };
  }
  const port = rng() > 0.5 ? ":8443" : "";
  const query = rng() > 0.5 ? `?k=${secretPass}` : "";
  return {
    url: `${pick(rng, SCHEMES)}://${secretUser}:${secretPass}@${host}${port}/${nestedPrefix}${owner}/${repo}${gitSuffix}${trailSlash}${query}`,
    secretUser,
    secretPass,
  };
}

describe("repo-slug Narrow-PBT", () => {
  it("never leaks credentials across random valid remote URLs and every returned slug passes isValidRepoSlug", () => {
    const rng = mulberry32(0xcafebabe);

    for (let trial = 0; trial < 200; trial += 1) {
      const owner = pick(rng, OWNERS);
      const repo = pick(rng, REPOS);
      const { url, secretUser, secretPass } = buildRandomRemoteUrl(rng, trial, owner, repo);

      const slug = deriveRepoSlugFromRemoteUrl(url);
      assert.equal(slug, `${owner}/${repo}`, `unexpected slug for ${url}`);
      assert.equal(isValidRepoSlug(slug), true);
      assert.equal(slug.includes(secretUser), false);
      assert.equal(slug.includes(secretPass), false);
      assert.equal(parseRepoSlugOrUrl(url), slug);
      assert.equal(parseRepoSlugOrUrl(slug), slug);
    }
  });

  it("always rejects traversal, backslashes, drive paths, whitespace, and disallowed schemes", () => {
    const rng = mulberry32(0xdeadbeef);
    const invalidUrls = [
      "https://example.test/acme/../widget.git",
      "git@example.test:acme/../widget.git",
      "git@example.test:acme/./widget.git",
      "https://example.test/acme\\widget.git",
      "X:\\repos\\acme\\widget",
      "file:///srv/repos/acme/widget.git",
      "ftp://example.test/acme/widget.git",
      "https://example.test/acme/wid get.git",
      "https://example.test/-owner/widget.git",
      "https://example.test/acme/-repo.git",
      "https://example.test/only-one-segment",
      "git@example.test://double/slash.git",
      "https://example.test/acme/widget\n",
      "https://example.test/acme/widget\0",
    ];

    for (let trial = 0; trial < 100; trial += 1) {
      const candidate = pick(rng, invalidUrls);
      const result = deriveRepoSlugFromRemoteUrl(candidate);
      assert.equal(result, undefined, `expected undefined for ${JSON.stringify(candidate)}`);
    }
  });
});
