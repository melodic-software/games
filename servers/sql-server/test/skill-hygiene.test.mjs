import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { createRegistrar } from "@melodic-software/harness-registrar";
import {
  checkFrontmatterKeyOrder,
  checkSkillByteBudget,
  findCatalogCodes,
  findDefaultNumbers,
  findUnknownTools,
  loadSkillCatalog,
} from "@melodic-software/mcp-skills";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { runRegisterCli } from "../skills/setup/scripts/register.mjs";
import { ALL_DEFAULT_NUMBERS } from "../src/core/config.ts";
import { REFUSALS } from "../src/core/outcomes.ts";
import { createSqlServer } from "../src/node/server.ts";

const packageRoot = join(import.meta.dirname, "..");
const SKILLS = ["choose-environment", "query-safely", "write-rows", "run-scripts"];
const LATER_TOOLS = ["script_dry_run", "script_commit", "apply_config"];
const FRONTMATTER_KEYS = ["name", "description", "disable-model-invocation"];
const SKILL_BYTE_BUDGET = 4_096;

const skillDir = (name) => join(packageRoot, "skills", name);
const readSkill = (name) => readFileSync(join(skillDir(name), "SKILL.md"), "utf8");

async function listServerTools() {
  const instance = createSqlServer({ configError: "test" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "skill-hygiene", version: "1.0.0" });
  await Promise.all([instance.server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const { tools } = await client.listTools();
    return tools.map((tool) => tool.name);
  } finally {
    await client.close();
    await instance.close();
  }
}

const listedTools = await listServerTools();
const knownTools = [...listedTools, ...LATER_TOOLS];
const refusalCodes = Object.keys(REFUSALS);

describe("sql-server skills hygiene", () => {
  it("excludes setup from the served skill catalog", () => {
    const catalog = loadSkillCatalog(join(packageRoot, "skills"), {
      exclude: ["setup"],
    });
    const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    const names = catalog.skills.map((skill) => skill.frontmatter.name).sort(byCodeUnit);
    assert.deepEqual(names, [...SKILLS].sort(byCodeUnit));
  });

  for (const name of SKILLS) {
    describe(name, () => {
      it("holds only SKILL.md with valid three-key LF frontmatter within byte budget", () => {
        assert.deepEqual(readdirSync(skillDir(name)), ["SKILL.md"]);
        const text = readSkill(name);
        assert.notEqual(text.charCodeAt(0), 0xfeff);
        assert.equal(text.includes("\r"), false);
        const parsed = checkFrontmatterKeyOrder(text, FRONTMATTER_KEYS);
        assert.ok("ok" in parsed, parsed.refused?.rule);
        assert.equal(Object.keys(parsed.fields).length, 3);
        const lines = text.split("\n").slice(1, 4);
        assert.equal(lines[0], `name: ${name}`);
        assert.match(lines[1], /^description: "[^"\\]+"$/);
        assert.equal(lines[2], "disable-model-invocation: false");

        const budget = checkSkillByteBudget(text, SKILL_BYTE_BUDGET);
        assert.ok(budget.ok, `${budget.bytes} bytes exceeds ${budget.maxBytes}`);
      });

      it("contains no default numbers, refusal codes, or unknown backticked tools", () => {
        const text = readSkill(name);
        assert.deepEqual(findDefaultNumbers(text, ALL_DEFAULT_NUMBERS), []);
        assert.deepEqual(findCatalogCodes(text, refusalCodes), []);
        assert.deepEqual(findUnknownTools(text, knownTools), []);
      });

      it("gates later script tools on tool-list presence only in run-scripts", () => {
        const text = readSkill(name);
        const named = LATER_TOOLS.filter((tool) => text.includes(tool));
        if (name !== "run-scripts") {
          assert.deepEqual(named, []);
          return;
        }
        assert.ok(named.includes("script_dry_run"));
        const firstParagraph = text
          .split(/\n\s*\n/)
          .find((paragraph) => paragraph.includes("script_dry_run"));
        assert.match(firstParagraph ?? "", /tool list/);
      });
    });
  }

  it("dry-runs register.mjs and refuses --scope project", async () => {
    const root = mkdtempSync(join(tmpdir(), "sql-reg-"));
    try {
      const proj = join(root, "repo");
      const ext = join(root, "ext");
      mkdirSync(proj, { recursive: true });
      mkdirSync(ext, { recursive: true });
      const cfgPath = join(ext, "config.json");
      writeFileSync(
        cfgPath,
        JSON.stringify({
          schemaVersion: 1,
          environments: {
            dev: {
              server: "db.example.test",
              databases: ["app"],
              expect: { serverName: "srv-dev" },
              auth: {
                type: "sql-login",
                user: { env: "RO_U" },
                password: { env: "RO_P" },
              },
              write: {
                mode: "approve",
                maxRows: 5,
                auth: {
                  type: "sql-login",
                  user: { env: "RW_U" },
                  password: { env: "RW_P" },
                },
              },
            },
          },
        }),
      );
      const registrar = createRegistrar({
        exec: { exec: async () => ({ exitCode: 0, stdout: "", stderr: "" }) },
      });
      const stdout = [];
      const stderr = [];
      const code = await runRegisterCli(
        [
          "register",
          "--harness",
          "codex",
          "--config",
          cfgPath,
          "--environment",
          "dev",
          "--dry-run",
        ],
        {
          registrar,
          projectDir: proj,
          stdout: (t) => stdout.push(t),
          stderr: (t) => stderr.push(t),
        },
      );
      assert.equal(code, 0, stderr.join(""));
      const roPlan = stdout.join("");
      assert.match(roPlan, /# Plan \(codex: sql-server\)/);
      assert.match(roPlan, /dist\/index\.js/);
      assert.match(roPlan, /RO_U/);
      assert.match(roPlan, /RO_P/);
      assert.equal(roPlan.includes("RW_U"), false, "read-only plan must not forward RW_U");
      assert.equal(roPlan.includes("RW_P"), false, "read-only plan must not forward RW_P");

      const rwStdout = [];
      const rwCode = await runRegisterCli(
        [
          "register",
          "--harness",
          "claude-code",
          "--config",
          cfgPath,
          "--environment",
          "dev",
          "--write",
          "--dry-run",
        ],
        {
          registrar,
          projectDir: proj,
          stdout: (t) => rwStdout.push(t),
          stderr: () => {},
        },
      );
      assert.equal(rwCode, 0);
      const rwPlan = rwStdout.join("");
      assert.match(rwPlan, /RW_U/);
      assert.match(rwPlan, /RW_P/);

      const errOut = [];
      const badCode = await runRegisterCli(
        [
          "register",
          "--harness",
          "claude-code",
          "--scope",
          "project",
          "--config",
          cfgPath,
          "--dry-run",
        ],
        {
          registrar,
          projectDir: proj,
          stdout: () => {},
          stderr: (t) => errOut.push(t),
        },
      );
      assert.equal(badCode, 1);
      assert.match(errOut.join(""), /Refusing project scope/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
