import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  BUILTIN_PROVIDER_IDS,
  createBuiltinCatalog,
  parseProviderDescriptor,
} from "./provider-catalog.ts";

test("builtin catalog loads all four providers and matches provider schema example", () => {
  const catalog = createBuiltinCatalog();
  const ids = catalog.list().map((item) => item.id);
  assert.deepEqual(ids, [...BUILTIN_PROVIDER_IDS]);

  for (const descriptor of catalog.list()) {
    assert.ok(descriptor.installHint.startsWith("Install: "));
    assert.ok(descriptor.meteredApiEnvVars.length >= 1);
    assert.equal(descriptor.authModeDescription.includes("$"), false);
  }

  const examplePath = join(import.meta.dirname, "../schemas/examples/provider.example.json");
  const parsedExample = parseProviderDescriptor(JSON.parse(readFileSync(examplePath, "utf8")));
  assert.deepEqual(parsedExample, catalog.get("codex"));
});

test("parseProviderDescriptor rejects unsafe binaries, missing hints, and malformed flags", () => {
  const codex = createBuiltinCatalog().get("codex");
  assert.ok(codex !== undefined);

  assert.throws(() => parseProviderDescriptor({ ...codex, binary: "/usr/bin/codex" }));
  assert.throws(() => parseProviderDescriptor({ ...codex, binary: ".." }));
  assert.throws(() => parseProviderDescriptor({ ...codex, installHint: "brew install codex" }));
  assert.throws(() =>
    parseProviderDescriptor({
      ...codex,
      promptDelivery: "flag",
      promptFlag: undefined,
    }),
  );
  assert.throws(() => parseProviderDescriptor({ ...codex, meteredApiEnvVars: ["lowercase_var"] }));
  assert.throws(() => parseProviderDescriptor({ ...codex, headlessArgs: ["exec\x00bad"] }));
});
