import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const scratch = mkdtempSync(join(tmpdir(), "recorded-calls-"));
after(() => rmSync(scratch, { recursive: true }));

const root = join(scratch, "repository");
const berries = join(root, "experiments/berries");
cpSync(join(import.meta.dirname, "../node/examples"), berries, { recursive: true });
const basket = join(berries, "basket.json");
const toolbox = [join(import.meta.dirname, "toolbox.ts"), "--root", root];

const pickTwice = `export const run = async ({ basket }, { call }) => {
  await call("pick-berries", { basket, color: "red" });
  return call("pick-berries", { basket, color: "blue" });
};`;
writeFileSync(join(berries, "pick-twice.ts"), pickTwice);
writeFileSync(
  join(berries, "pick-twice.tool.json"),
  JSON.stringify({
    summary: "Pick two colors",
    input: { type: "object", properties: { basket: { type: "string" } } },
    writes: "basket/1",
  }),
);
const pickAloud = `import { trace } from ${JSON.stringify(import.meta.resolve("@opentelemetry/api"))};
export const run = ({ basket }) => {
  trace.getTracer("orchard").startSpan(basket).end();
  trace.getActiveSpan().setAttribute("basket", basket).recordException(new Error(basket));
  return { format: "basket", version: 1, berries: [] };
};`;
writeFileSync(join(berries, "pick-aloud.ts"), pickAloud);
cpSync(join(berries, "pick-twice.tool.json"), join(berries, "pick-aloud.tool.json"));
const cook = join(root, "tools/cook");
mkdirSync(join(cook, "commands"), { recursive: true });
writeFileSync(join(cook, "commands/cook.mjs"), "process.exit(7);");
writeFileSync(
  join(cook, "module.json"),
  JSON.stringify({ summary: "Cook", start: [process.execPath, "commands/cook.mjs"] }),
);

interface Recorded {
  readonly name: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly status: { readonly code?: number };
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly attributes: { key: string; value: { intValue?: number; stringValue?: string } }[];
}

function openHome(name: string, different: NodeJS.ProcessEnv = {}) {
  const state = join(scratch, name);
  const calls = join(state, "toolbox/calls");
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: join(scratch, "person"),
    XDG_STATE_HOME: state,
    ...different,
  };
  const readText = (): string =>
    existsSync(calls)
      ? readdirSync(calls)
          .map((file) => readFileSync(join(calls, file), "utf8"))
          .join("")
      : "";
  return {
    calls,
    env,
    readText,
    readSpans: (): Recorded[] =>
      readText()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line).resourceSpans[0].scopeSpans[0].spans[0]),
    shell: (...words: string[]) =>
      spawnSync(process.execPath, [...toolbox, ...words], { encoding: "utf8", env }),
  };
}

const attributeOf = ({ attributes }: Recorded, wanted: string) => {
  const value = attributes.find(({ key }) => key === wanted)?.value;
  return value?.intValue ?? value?.stringValue;
};

test("each call of a tool is one span with its time, exit code and memory", () => {
  const { shell, readSpans, calls } = openHome("each");
  assert.equal(shell("pick-berries", "--basket", basket, "--color", "red").status, 0);
  assert.equal(shell("pick-berries", "--basket", basket, "--color", "none").status, 1);
  assert.equal(shell("pick-berries", "--basket", "missing.json", "--color", "red").status, 2);
  const spans = readSpans();
  assert.deepEqual(
    spans.map((span) => [
      span.name,
      attributeOf(span, "process.exit.code"),
      attributeOf(span, "error.type"),
      span.status.code,
    ]),
    [
      ["pick-berries", 0, undefined, undefined],
      ["pick-berries", 1, "1", 2],
      ["pick-berries", 2, "Error", 2],
    ],
  );
  for (const span of spans) {
    assert.ok(BigInt(span.endTimeUnixNano) > BigInt(span.startTimeUnixNano));
    assert.ok(Number(attributeOf(span, "toolbox.memory.peak")) > 10_000_000);
  }
  assert.equal(statSync(calls).mode & 0o777, 0o700);
  assert.equal(statSync(join(calls, readdirSync(calls)[0] ?? "")).mode & 0o777, 0o600);
});

test("no argument is recorded, also when an error quotes it", () => {
  const { shell, readText } = openHome("private");
  const { stderr } = shell("pick-berries", "--basket", "/secret/plum.json", "--color", "plum");
  assert.match(stderr, /plum/);
  assert.match(readText(), /pick-berries/);
  assert.doesNotMatch(readText(), /plum/);
});

test("what a tool or its libraries tell is left out, also when they add it to the call", () => {
  const { shell, readSpans, readText } = openHome("aloud");
  assert.equal(shell("pick-aloud", "--basket", "plum").status, 0);
  assert.deepEqual(
    readSpans().map(({ name }) => name),
    ["pick-aloud"],
  );
  assert.doesNotMatch(readText(), /plum/);
});

test("over MCP the calls are recorded, without their arguments", async () => {
  const { env, readSpans, readText } = openHome("mcp");
  const client = new Client({ name: "test", version: "0.0.0" });
  const args = [...toolbox, "mcp"];
  await client.connect(new StdioClientTransport({ command: process.execPath, args, env }));
  await client.callTool({ name: "pick-berries", arguments: { basket, color: "red" } });
  await client.callTool({ name: "pick-berries", arguments: { basket: "plum", color: "plum" } });
  await client.callTool({ name: "plum", arguments: {} }).catch(() => undefined);
  await client.close();
  assert.deepEqual(
    readSpans().map((span) => [span.name, attributeOf(span, "process.exit.code")]),
    [
      ["pick-berries", 0],
      ["pick-berries", 2],
    ],
  );
  assert.doesNotMatch(readText(), /plum/);
});

test("a call that another call makes points to that one", () => {
  const { shell, readSpans } = openHome("nested");
  assert.equal(shell("pick-twice", "--basket", basket).status, 0);
  const [first, second, outer] = readSpans();
  assert.equal(outer?.name, "pick-twice");
  assert.equal(outer?.parentSpanId, undefined);
  assert.deepEqual([first?.parentSpanId, second?.parentSpanId], [outer?.spanId, outer?.spanId]);
});

test("a program is recorded with its exit code, and its memory is not guessed", () => {
  const { shell, readSpans } = openHome("program");
  assert.equal(shell("cook", "plum").status, 7);
  const [span] = readSpans();
  assert.ok(span);
  assert.deepEqual([span.name, attributeOf(span, "process.exit.code")], ["cook", 7]);
  assert.equal(attributeOf(span, "toolbox.memory.peak"), undefined);
});

test("the first call of a day deletes what is older than thirty days", () => {
  const { shell, calls } = openHome("old");
  mkdirSync(calls, { recursive: true });
  const kept = `${new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)}.jsonl`;
  for (const name of ["2020-01-01.jsonl", kept]) {
    writeFileSync(join(calls, name), "");
  }
  shell("pick-berries", "--basket", basket, "--color", "red");
  const left = readdirSync(calls);
  assert.equal(left.length, 2);
  assert.equal(left[0], kept);
});

test("a call that cannot be recorded says so and still gives its answer", () => {
  const { shell, calls } = openHome("blocked");
  mkdirSync(join(calls, ".."), { recursive: true });
  writeFileSync(calls, "a file where the folder belongs");
  const { status, stdout, stderr } = shell("pick-berries", "--basket", basket, "--color", "red");
  assert.equal(status, 0);
  assert.match(stdout, /red/);
  assert.match(stderr, /^This call was not recorded: /);
});

test("OTEL_SDK_DISABLED=true records nothing", () => {
  const { shell, readText } = openHome("off", { OTEL_SDK_DISABLED: "true" });
  assert.equal(shell("pick-berries", "--basket", basket, "--color", "red").status, 0);
  assert.equal(readText(), "");
});
