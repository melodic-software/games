import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

import { findCatalogCodes, findDefaultNumbers } from "@melodic-software/mcp-skills";
import { testServedSkill } from "@melodic-software/mcp-skills/testing";

import { createCloudAgentServer, DEFAULT_TIMEOUT_MS, MAX_PROMPT_CHARS } from "../src/server.ts";
import { TEST_CONFIG, TEST_WORKFLOW } from "../src/test-support/config.ts";

const run = { workflow: TEST_WORKFLOW, maxActivePerRepository: 1 };
const text = await testServedSkill({
  name: "cloud-agent",
  server: createCloudAgentServer({
    config: { ...TEST_CONFIG, readonlyRun: run, draftPrRun: run },
    allowDispatch: true,
    allowDelete: true,
  }),
  timeoutDefaults: [DEFAULT_TIMEOUT_MS],
  hasNumericDefaults: false,
});

const CODE_LITERAL = /["']([A-Z][A-Z0-9_]+)["']/g;
const CATALOGS = [
  new URL("../src/errors.ts", import.meta.url),
  new URL("../src/placement-policy.ts", import.meta.url),
  new URL("../src/errors.ts", import.meta.resolve("@melodic-software/github-cli")),
];

it("leaves diagnostic and refusal codes to the cloud catalogs", () => {
  for (const catalog of CATALOGS) {
    const source = readFileSync(catalog, "utf8");
    const codes = Array.from(source.matchAll(CODE_LITERAL), ([, code]) => code);
    assert.ok(codes.length > 0, catalog.href);
    assert.deepEqual(findCatalogCodes(text, codes), []);
  }
});

it("leaves the task size limit to the start tools", () => {
  assert.deepEqual(findDefaultNumbers(text, [MAX_PROMPT_CHARS], { includeSeconds: false }), []);
});
