import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";

import {
  type Argument,
  type Given,
  openToolbox,
  type Tool,
  type Toolbox,
  type ToolEvent,
} from "@melodic-software/command-runtime";

import { commandLine } from "./command-line.ts";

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

function kebabOf(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

const scratch = mkdtempSync(join(tmpdir(), "command-line-pbt-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const toolboxBin = join(import.meta.dirname, "toolbox.ts");
const strFields = ["targetPath", "outputName", "colorCode"] as const;
const numFields = ["maxCount", "retryLimit"] as const;
const boolFields = ["dryRun", "strictMode"] as const;
const arrFields = ["tagList"] as const;

function fakeToolbox(
  tool: Tool,
  handler: (given: Given, tell: (event: ToolEvent) => void) => { answer: Given; isNo: boolean },
): Toolbox {
  return {
    tools: new Map([[tool.name, tool]]),
    programs: new Map(),
    problems: [],
    schemaOf: () => ({}),
    layersFor: () => [],
    call: async (_name: string, given: Given) => handler(given, () => undefined).answer,
    carryOut: async (
      _name: string,
      given: Given,
      show: (event: ToolEvent) => void = () => undefined,
    ) => handler(given, show),
  } as unknown as Toolbox;
}

function buildSampleTool(trial: number): Tool {
  const properties: Record<string, Argument> = {};
  for (const key of strFields) {
    properties[key] = { type: "string", description: `String ${key}` };
  }
  for (const key of numFields) {
    properties[key] = { type: "number", description: `Number ${key}` };
  }
  for (const key of boolFields) {
    properties[key] = { type: "boolean", description: `Boolean ${key}` };
  }
  for (const key of arrFields) {
    properties[key] = { type: "array", items: { type: "number" }, description: `Array ${key}` };
  }
  return {
    name: `sample-${trial}`,
    summary: `Sample ${trial}`,
    writes: "settings/1",
    takes: { type: "object", properties },
    shellOnly: false,
    shellOnlyArguments: [],
  };
}

function appendScalarFlags(
  rng: () => number,
  args: string[],
  expected: Record<string, unknown>,
): void {
  for (const key of strFields) {
    if (rng() < 0.7) {
      const val = `val-${nextInt(rng, 0, 999)}`;
      expected[key] = val;
      args.push(`--${kebabOf(key)}`, val);
    }
  }
  for (const key of numFields) {
    if (rng() < 0.7) {
      const val = nextInt(rng, -50, 500);
      expected[key] = val;
      args.push(...(val < 0 ? [`--${kebabOf(key)}=${val}`] : [`--${kebabOf(key)}`, String(val)]));
    }
  }
}

function appendToggleFlags(
  rng: () => number,
  args: string[],
  expected: Record<string, unknown>,
): void {
  for (const key of boolFields) {
    if (rng() < 0.7) {
      const val = rng() < 0.5;
      expected[key] = val;
      args.push(val ? `--${kebabOf(key)}` : `--no-${kebabOf(key)}`);
    }
  }
  for (const key of arrFields) {
    const len = nextInt(rng, 0, 3);
    if (len > 0) {
      const nums = Array.from({ length: len }, () => nextInt(rng, 1, 99));
      expected[key] = nums;
      args.push(...nums.flatMap((item) => [`--${kebabOf(key)}`, String(item)]));
    }
  }
}

function generateFlags(rng: () => number): { args: string[]; expected: Record<string, unknown> } {
  const expected: Record<string, unknown> = {};
  const args: string[] = ["--json"];
  appendScalarFlags(rng, args, expected);
  appendToggleFlags(rng, args, expected);
  return { args, expected };
}

function assertJsonStream(lines: readonly string[], emitEvent: boolean, trial: number): void {
  if (emitEvent) {
    assert.equal(lines.length, 2);
    assert.equal(JSON.parse(lines[0] as string).text, `step ${trial}`);
    assert.equal(JSON.parse(lines[1] as string).settings.trial, trial);
    assert.equal((lines[1] as string).includes("\n"), false);
    return;
  }
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0] as string).settings.trial, trial);
}

async function assertHelpListing(tool: Tool): Promise<void> {
  const helpLines: string[] = [];
  let carryCalled = false;
  const helpResult = await commandLine(["--help"], {
    toolbox: fakeToolbox(tool, () => {
      carryCalled = true;
      return { answer: {}, isNo: false };
    }),
    tool,
    print: (line) => helpLines.push(line),
  });
  assert.equal(helpResult, false);
  assert.equal(carryCalled, false);
  const helpText = helpLines.join("\n");
  for (const key of Object.keys(tool.takes.properties)) {
    assert.ok(helpText.includes(`--${kebabOf(key)}`));
  }
}

async function runCommandLineTrial(rng: () => number, trial: number): Promise<void> {
  const tool = buildSampleTool(trial);
  const { args, expected } = generateFlags(rng);
  let seenGiven: Given | undefined;
  const expectedNo = rng() < 0.5;
  const emitEvent = rng() < 0.5;
  const lines: string[] = [];
  const toolbox = fakeToolbox(tool, (given, tell) => {
    seenGiven = given;
    if (emitEvent) {
      tell({
        format: "tool-event",
        version: 1,
        id: `evt-${trial}`,
        name: "step.done",
        at: 1700000000000 + trial,
        from: tool.name,
        text: `step ${trial}`,
      });
    }
    return { answer: { format: "settings", version: 1, settings: { trial } }, isNo: expectedNo };
  });

  const isNo = await commandLine(args, { toolbox, tool, print: (line) => lines.push(line) });
  assert.equal(isNo, expectedNo);
  assert.deepEqual(seenGiven, expected);
  assertJsonStream(lines, emitEvent, trial);
  await assertHelpListing(tool);

  await assert.rejects(
    commandLine(["--max-count", "not-a-number"], { toolbox, tool, print: () => undefined }),
    (thrown: unknown) =>
      (thrown as { exitCode?: number }).exitCode === 2 &&
      (thrown as Error).message.includes("--max-count"),
  );
  await assert.rejects(
    commandLine([`--unknown-flag-${trial}`], { toolbox, tool, print: () => undefined }),
    (thrown: unknown) =>
      (thrown as { exitCode?: number }).exitCode === 2 &&
      (thrown as Error).message.includes("--help"),
  );
}

test("PBT: commandLine parses camelCase flags across types, emits valid JSON, and rejects malformed or unknown flags", async () => {
  const rng = createPrng(0x201501);
  for (let trial = 0; trial < 80; trial += 1) {
    await runCommandLineTrial(rng, trial);
  }
});

function writeSimpleTool(root: string, name: string, summary: string): void {
  const dir = join(root, "libraries/demo/commands");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${name}.tool.json`),
    JSON.stringify({
      summary,
      input: { type: "object", properties: {} },
      writes: "settings/1",
    }),
  );
  writeFileSync(
    join(dir, `${name}.ts`),
    'export const run = () => ({ format: "settings", version: 1, settings: {} });\n',
  );
}

test("PBT: --root and --beside merge tool sets with root precedence and refuse missing directories with exit 2", async () => {
  const rng = createPrng(0x201502);
  const pool = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta"] as const;

  for (let trial = 0; trial < 25; trial += 1) {
    const rootDir = join(scratch, `pair-${trial}`, "root");
    const besideDir = join(scratch, `pair-${trial}`, "beside");
    mkdirSync(rootDir, { recursive: true });
    mkdirSync(besideDir, { recursive: true });

    const inRoot = new Set<string>();
    const inBeside = new Set<string>();
    for (const name of pool) {
      if (rng() < 0.5) {
        inRoot.add(name);
        writeSimpleTool(rootDir, name, `from-root-${name}`);
      }
      if (rng() < 0.5) {
        inBeside.add(name);
        writeSimpleTool(besideDir, name, `from-beside-${name}`);
      }
    }

    const toolbox = await openToolbox(rootDir, { beside: besideDir });
    assert.deepEqual(toolbox.problems, []);
    const expectedUnion = new Set([...inRoot, ...inBeside]);
    assert.equal(toolbox.tools.size, expectedUnion.size);

    for (const name of expectedUnion) {
      const found = toolbox.tools.get(name);
      assert.ok(found);
      const expectedSummary = inRoot.has(name) ? `from-root-${name}` : `from-beside-${name}`;
      assert.equal(found.summary, expectedSummary);
    }
  }

  for (let trial = 0; trial < 5; trial += 1) {
    const validRoot = join(scratch, `cli-valid-${trial}`, "root");
    const validBeside = join(scratch, `cli-valid-${trial}`, "beside");
    mkdirSync(validRoot, { recursive: true });
    mkdirSync(validBeside, { recursive: true });

    const helpRun = spawnSync(
      process.execPath,
      [toolboxBin, "--root", validRoot, "--beside", validBeside, "mcp", "--help"],
      { encoding: "utf8" },
    );
    assert.equal(helpRun.status, 0, helpRun.stderr);
    assert.ok(helpRun.stdout.includes(`--root "${resolve(validRoot)}"`));
    assert.ok(helpRun.stdout.includes(`--beside "${resolve(validBeside)}"`));

    const missingRoot = join(scratch, `missing-root-${trial}`);
    const badRoot = spawnSync(process.execPath, [toolboxBin, "--root", missingRoot], {
      encoding: "utf8",
    });
    assert.equal(badRoot.status, 2);
    assert.ok(badRoot.stderr.includes("Write --root <folder>"));

    const missingBeside = join(scratch, `missing-beside-${trial}`);
    const badBeside = spawnSync(
      process.execPath,
      [toolboxBin, "--root", validRoot, "--beside", missingBeside],
      { encoding: "utf8" },
    );
    assert.equal(badBeside.status, 2);
    assert.ok(badBeside.stderr.includes("Write --beside <folder>"));
  }
});
