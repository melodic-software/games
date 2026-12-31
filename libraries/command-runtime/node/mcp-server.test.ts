import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { needsShell, withoutShellOnlyArguments } from "./mcp-server.ts";
import { type Argument, openToolbox, type Tool } from "./tools.ts";

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function nextInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

const argNames = [
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "command",
  "exec",
  "output",
  "mode",
  "limit",
] as const;

const scratch = mkdtempSync(join(tmpdir(), "mcp-server-pbt-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

function generateToolCase(rng: () => number, trial: number) {
  const selected = argNames.slice(0, nextInt(rng, 1, argNames.length));
  const properties: Record<string, Argument> = {};
  const required: string[] = [];
  const shellOnlyArguments: string[] = [];

  for (const name of selected) {
    properties[name] = { type: rng() < 0.7 ? "string" : "number", description: `Arg ${name}` };
    if (rng() < 0.35) {
      required.push(name);
    }
    if (rng() < 0.35) {
      shellOnlyArguments.push(name);
    }
  }

  const tool: Tool = {
    name: `tool-${trial}`,
    summary: `Summary ${trial}`,
    writes: "settings/1",
    takes: { type: "object", required, properties },
    shellOnly: rng() < 0.25,
    shellOnlyArguments,
  };
  return { tool, selected };
}

function assertMcpExposure(tool: Tool, selected: readonly string[]): void {
  const required = tool.takes.required ?? [];
  const hasRequiredShellArg = tool.shellOnlyArguments.some((name) => required.includes(name));
  assert.equal(needsShell(tool), tool.shellOnly || hasRequiredShellArg);

  const scrubbed = withoutShellOnlyArguments(tool);
  const scrubbedKeys = Object.keys(scrubbed.properties);
  for (const shellArg of tool.shellOnlyArguments) {
    assert.equal(scrubbedKeys.includes(shellArg), false);
  }
  for (const name of selected) {
    if (!tool.shellOnlyArguments.includes(name)) {
      assert.deepEqual(scrubbed.properties[name], tool.takes.properties[name]);
    }
  }
  if (!needsShell(tool)) {
    for (const req of required) {
      assert.equal(scrubbedKeys.includes(req), true);
    }
  }
}

test("PBT: shellOnly tools and required shellOnlyArguments are excluded from MCP; optional shellOnlyArguments are stripped", () => {
  const rng = createPrng(0x154c91);
  for (let trial = 0; trial < 200; trial += 1) {
    const { tool, selected } = generateToolCase(rng, trial);
    assertMcpExposure(tool, selected);
  }
});

test("PBT: openToolbox records shellOnly flags and strips shellOnly keyword from exposed tool schemas", async () => {
  const repo = join(scratch, "repo");
  const commandsDir = join(repo, "libraries/demo/commands");
  mkdirSync(commandsDir, { recursive: true });
  const rng = createPrng(0x154c92);

  for (let idx = 0; idx < 20; idx += 1) {
    const toolShellOnly = rng() < 0.4;
    const argShellOnly = rng() < 0.5;
    const argRequired = rng() < 0.5;
    const card = {
      summary: `Demo tool ${idx}`,
      ...(toolShellOnly ? { shellOnly: true } : {}),
      input: {
        type: "object",
        required: argRequired ? ["runner"] : [],
        properties: {
          runner: { type: "string", ...(argShellOnly ? { shellOnly: true } : {}) },
          note: { type: "string" },
        },
      },
      writes: "settings/1",
    };
    writeFileSync(join(commandsDir, `demo-${idx}.tool.json`), JSON.stringify(card));
    writeFileSync(
      join(commandsDir, `demo-${idx}.ts`),
      'export const run = () => ({ format: "settings", version: 1, settings: {} });\n',
    );
  }

  const toolbox = await openToolbox(repo);
  assert.deepEqual(toolbox.problems, []);
  assert.equal(toolbox.tools.size, 20);

  const checkRng = createPrng(0x154c92);
  for (let idx = 0; idx < 20; idx += 1) {
    const toolShellOnly = checkRng() < 0.4;
    const argShellOnly = checkRng() < 0.5;
    const argRequired = checkRng() < 0.5;
    const tool = toolbox.tools.get(`demo-${idx}`);
    assert.ok(tool);
    assert.equal(tool.shellOnly, toolShellOnly);
    assert.deepEqual(tool.shellOnlyArguments, argShellOnly ? ["runner"] : []);
    assert.doesNotMatch(JSON.stringify(tool.takes), /"shellOnly"/);
    assert.equal(needsShell(tool), toolShellOnly || (argShellOnly && argRequired));
  }
});
