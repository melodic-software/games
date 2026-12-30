import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { loadSkillCatalog } from "./catalog.ts";
import { createMcpServerWithSkills, jsonResponse } from "./sdk-adapter.ts";
import { testServedSkill } from "./testing.ts";

const root = mkdtempSync(join(tmpdir(), "mcp-skills-testing-subpath-"));
try {
  const skillDir = join(root, "demo-skill");
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(
    join(skillDir, "SKILL.md"),
    [
      "---",
      "name: demo-skill",
      "description: Demonstrates the served-skill hygiene test harness.",
      "---",
      "",
      "Call `demo_ping` to verify connectivity.",
      "",
    ].join("\n"),
    "utf8",
  );
  const catalog = loadSkillCatalog(root);
  const server = createMcpServerWithSkills(
    {
      name: "demo-skill-server",
      version: "0.1.0",
      instructions: "Demo instructions.",
      defaultSkillsDir: root,
    },
    { skillCatalog: catalog },
    (mcp) => {
      mcp.registerTool(
        "demo_ping",
        {
          description: "Returns ok.",
          inputSchema: {
            limit: z.number().int().default(10).describe("Maximum items (default: 10)."),
          },
        },
        async () => jsonResponse({ ok: true }),
      );
    },
  );
  const text = await testServedSkill({ name: "demo-skill", server });
  assert.ok(text.includes("`demo_ping`"));
} finally {
  rmSync(root, { recursive: true, force: true });
}
