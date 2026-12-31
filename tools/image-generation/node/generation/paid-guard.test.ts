import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { onlyPrograms, scratch } from "../fixtures/only-programs.ts";
import { refuseWhenPaid as refuseClaudeWhenPaid } from "./claude-draws.ts";
import { MissingHere, type Order, OutOfUsage } from "./provider.ts";
import * as antigravity from "./providers/antigravity.ts";
import * as claudeDrawing from "./providers/claude-drawing.ts";
import * as codex from "./providers/codex.ts";
import { onlyNeeded, runProgram } from "./run-program.ts";

function makeRng(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const integer = (low: number, high: number): number =>
    Math.floor(low + next() * (high - low + 1));
  const pick = <Item>(items: readonly Item[]): Item => items[integer(0, items.length - 1)] as Item;
  return { next, integer, pick };
}

const allowedExact = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "TZ",
  "LANG",
  "LANGUAGE",
  "TMPDIR",
  "TMP",
  "TEMP",
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "NODE_EXTRA_CA_CERTS",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "USERPROFILE",
  "USERNAME",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
] as const;

const allowedPrefixes = ["LC_ALL", "LC_CTYPE", "LC_TIME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME"];

const disallowedSamples = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "AWS_SECRET_ACCESS_KEY",
  "GITHUB_TOKEN",
  "NPM_TOKEN",
  "AUTH_TOKEN",
  "PROVIDER_CREDENTIAL",
  "BILLING_ACCOUNT",
  "MY_PATH",
  "PATH_EXTRA",
  "HOME_BACKUP",
  "XDG",
  "LC",
  "NOT_XDG_HOME",
  "NOT_LC_ALL",
  "INIT_CWD",
  "CLAUDE_API_KEY",
  "CODEX_API_KEY",
] as const;

function randomizeCase(word: string, rng: ReturnType<typeof makeRng>): string {
  return [...word]
    .map((letter) => (rng.next() < 0.5 ? letter.toLowerCase() : letter.toUpperCase()))
    .join("");
}

function makeOrder(prefix: string, weekMustStay = 0): Order {
  return {
    words: "A paper lantern",
    shape: "3:2",
    references: [],
    weekMustStay,
    forget: false,
    looks: 0,
    workFolder: mkdtempSync(join(scratch, `${prefix}-`)),
    signal: AbortSignal.timeout(10_000),
  };
}

function buildSeededEnv(trial: number, rng: ReturnType<typeof makeRng>) {
  const source: NodeJS.ProcessEnv = {};
  const expectedAllowed = new Map<string, string>();
  const forbiddenKeys: string[] = [];

  const allowCount = rng.integer(1, 8);
  for (let index = 0; index < allowCount; index += 1) {
    const base =
      rng.next() < 0.7 ? rng.pick(allowedExact) : `${rng.pick(allowedPrefixes)}_${index}`;
    const name = randomizeCase(base, rng);
    const value = `allowed-${trial}-${index}`;
    source[name] = value;
    expectedAllowed.set(name, value);
  }

  const secretCount = rng.integer(2, 10);
  for (let index = 0; index < secretCount; index += 1) {
    const name =
      rng.next() < 0.7
        ? randomizeCase(rng.pick(disallowedSamples), rng)
        : `CUSTOM_UNTRUSTED_${trial}_${index}`;
    if (expectedAllowed.has(name)) {
      continue;
    }
    source[name] = `untrusted-value-${trial}-${index}`;
    forbiddenKeys.push(name);
  }
  return { source, expectedAllowed, forbiddenKeys };
}

test("onlyNeeded never leaks non-allowlisted variables and is idempotent across seeded maps", () => {
  const rng = makeRng(0x7a11b2c3);
  for (let trial = 0; trial < 200; trial += 1) {
    const { source, expectedAllowed, forbiddenKeys } = buildSeededEnv(trial, rng);
    const filtered = onlyNeeded(source);
    assert.deepEqual(onlyNeeded(filtered), filtered);
    for (const key of Object.keys(filtered)) {
      assert.ok(Object.hasOwn(source, key));
    }
    for (const [name, value] of expectedAllowed) {
      assert.equal(filtered[name], value);
    }
    for (const name of forbiddenKeys) {
      assert.equal(Object.hasOwn(filtered, name), false, `leaked ${name}`);
    }
  }
});

test("runProgram strips seeded non-allowlisted variables before spawning a child", async (context) => {
  const rng = makeRng(0x8b22c3d4);
  onlyPrograms(context, { dump: () => JSON.stringify(Object.keys(process.env)) });
  const injected: string[] = [];
  for (let index = 0; index < 8; index += 1) {
    injected.push(`SYNTH_VAR_${rng.integer(1000, 9999)}_${index}`);
  }
  const previous = injected.map((name) => [name, process.env[name]] as const);
  for (const name of injected) {
    process.env[name] = "synthetic-non-allowlisted";
  }
  const prevLocale = process.env["LC_TEST_GUARD"];
  process.env["LC_TEST_GUARD"] = "C";
  context.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    if (prevLocale === undefined) {
      delete process.env["LC_TEST_GUARD"];
    } else {
      process.env["LC_TEST_GUARD"] = prevLocale;
    }
  });
  const { stdout } = await runProgram("dump", [], makeOrder("env-guard"));
  const seenKeys = new Set<string>(JSON.parse(stdout));
  assert.ok(seenKeys.has("PATH"));
  assert.ok(seenKeys.has("LC_TEST_GUARD"));
  for (const name of injected) {
    assert.equal(seenKeys.has(name), false, `child saw ${name}`);
  }
});

test("Claude refuseWhenPaid fails closed on every seeded non-subscription status", async (context) => {
  const rng = makeRng(0x9c33d4e5);
  const nonSubscriptionPayloads = [
    "",
    "not json at all",
    "{}",
    JSON.stringify({ authMethod: null }),
    JSON.stringify({ authMethod: true }),
    JSON.stringify({ authMethod: 42 }),
    JSON.stringify({ authMethod: "api_key" }),
    JSON.stringify({ authMethod: "console" }),
    JSON.stringify({ authMethod: "bedrock" }),
    JSON.stringify({ authMethod: "vertex" }),
    JSON.stringify({ authMethod: "CLAUDE.AI" }),
    JSON.stringify({ authMethod: " claude.ai " }),
    JSON.stringify({ authMethod: `custom-${rng.integer(10, 99)}` }),
  ];
  const doors = { call: () => Promise.reject(new Error("must not call tool")) };
  for (const payload of nonSubscriptionPayloads) {
    const { asked } = onlyPrograms(context, { claude: () => payload });
    await assert.rejects(refuseClaudeWhenPaid(makeOrder("claude-refuse")), MissingHere);
    await assert.rejects(claudeDrawing.make(makeOrder("claude-make"), doors), MissingHere);
    assert.ok(asked("claude").every(([first]) => first === "auth"));
  }

  onlyPrograms(context, { claude: () => JSON.stringify({ authMethod: "claude.ai" }) });
  await assert.doesNotReject(refuseClaudeWhenPaid(makeOrder("claude-ok")));
});

test("Codex fails closed on seeded non-ChatGPT login states and never runs exec", async (context) => {
  const rng = makeRng(0xad44e5f6);
  const refusedStates = [
    "",
    "Not logged in",
    "Logged in using API key",
    "Logged in using chatgpt",
    "using ChatGpt",
    JSON.stringify({ mode: "api" }),
    `unknown status ${rng.integer(100, 999)}`,
  ];
  for (const state of refusedStates) {
    const { asked } = onlyPrograms(context, { codex: () => state });
    await assert.rejects(codex.make(makeOrder("codex-refuse")), MissingHere);
    assert.deepEqual(asked("codex"), [["login", "status"]]);
  }
});

test("Antigravity fails closed on seeded invalid, empty, or insufficient usage", async (context) => {
  const rng = makeRng(0xbe55f607);
  const stubAgy = (usagePayload: string) => {
    const programs = onlyPrograms(context, {
      agy: ([first]) => {
        const { readFileSync } = process.getBuiltinModule("node:fs");
        if (first === "usage") {
          return readFileSync(`${process.env["HOME"]}/limits`, "utf8");
        }
        return "";
      },
    });
    writeFileSync(join(programs.home, "limits"), usagePayload);
    return programs;
  };
  const groupOf = (buckets: readonly object[]): string =>
    JSON.stringify({ command: { data: { groups: [{ name: "Gemini Models", buckets }] } } });
  const neverPrinted = (calls: string[][]): boolean =>
    calls.every(([first]) => first !== "--print");

  const missingPayloads = [
    "",
    "sign in required",
    "{}",
    JSON.stringify({
      command: {
        data: { groups: [{ name: "Other", buckets: [{ name: "Weekly", remaining_fraction: 1 }] }] },
      },
    }),
    groupOf([]),
  ];
  for (const payload of missingPayloads) {
    const { asked } = stubAgy(payload);
    await assert.rejects(antigravity.make(makeOrder("agy-missing")), MissingHere);
    assert.ok(neverPrinted(asked("agy")));
  }

  const badFractions: readonly unknown[] = [0, -0.01, -1, null, "1", {}, []];
  for (const bad of badFractions) {
    const payload = groupOf([
      { name: "Weekly Limit Remaining", remaining_fraction: 0.9 },
      { name: "Five Hour Limit Remaining", remaining_fraction: bad },
    ]);
    const { asked } = stubAgy(payload);
    await assert.rejects(antigravity.make(makeOrder("agy-empty")), OutOfUsage);
    assert.ok(neverPrinted(asked("agy")));
  }

  for (let trial = 0; trial < 6; trial += 1) {
    const weekMustStay = rng.integer(10, 95);
    const belowFraction = Math.max(0.01, (weekMustStay - rng.integer(1, 9)) / 100);
    const payload = groupOf([
      { name: "Weekly Limit Remaining", remaining_fraction: belowFraction },
      { name: "Five Hour Limit Remaining", remaining_fraction: 0.8 },
    ]);
    const { asked } = stubAgy(payload);
    await assert.rejects(antigravity.make(makeOrder("agy-week", weekMustStay)), OutOfUsage);
    assert.ok(neverPrinted(asked("agy")));
  }

  const noWeekly = groupOf([{ name: "Five Hour Limit Remaining", remaining_fraction: 1 }]);
  const { asked } = stubAgy(noWeekly);
  await assert.rejects(
    antigravity.make(makeOrder("agy-no-week", rng.integer(1, 50))),
    /does not say how much of the week/,
  );
  assert.ok(neverPrinted(asked("agy")));
});
