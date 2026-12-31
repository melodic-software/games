import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { isValidCommitSha, isValidRepoName, parsePositiveIntFlag } from "./inputs.ts";
import { defaultPolicy, parsePolicy } from "./policy.ts";

test("policy & validators: schema example parses cleanly and strict validators reject malformed input", () => {
  const examplePath = join(
    import.meta.dirname,
    "../schemas/examples/failed-checks-policy.example.json",
  );
  const parsed = parsePolicy(JSON.parse(readFileSync(examplePath, "utf8")));
  assert.deepEqual(parsed, defaultPolicy());

  assert.throws(() => parsePolicy({ logs: { maxArchiveBytes: 512 } }));
  assert.throws(() => parsePolicy({ logs: { defaultTailLines: 0 } }));
  assert.throws(() => parsePolicy({ logs: { stripAnsi: "yes" } }));
  assert.throws(() => parsePolicy({ annotations: { defaultLevels: [] } }));
  assert.throws(() => parsePolicy({ annotations: { defaultLevels: ["critical"] } }));

  assert.equal(parsePositiveIntFlag("42"), 42);
  assert.equal(parsePositiveIntFlag("0"), undefined);
  assert.equal(parsePositiveIntFlag("1.5"), undefined);
  assert.equal(parsePositiveIntFlag("12px"), undefined);

  assert.equal(isValidRepoName("acme/demo-app"), true);
  assert.equal(isValidRepoName("../escape"), false);
  assert.equal(isValidRepoName("no-slash"), false);

  assert.equal(isValidCommitSha("abc1234"), true);
  assert.equal(isValidCommitSha("0123456789abcdef0123456789abcdef01234567"), true);
  assert.equal(isValidCommitSha("123456"), false);
  assert.equal(isValidCommitSha("zzzzzzz"), false);
});
