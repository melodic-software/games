import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  buildInvocation,
  defaultTrustedPolicy,
  isSafeModelName,
  mergeConfigs,
  parsePositiveInt,
  parseTrustedPolicy,
  parseUntrustedRepoConfig,
} from "./config-merge.ts";
import type { ProviderDescriptor } from "./ports.ts";
import { createBuiltinCatalog } from "./provider-catalog.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const chosen = items[Math.floor(rng() * items.length)];
  assert.ok(chosen !== undefined);
  return chosen;
}

function verifyProperty<T>(
  name: string,
  samples: readonly T[],
  shrink: (sample: T) => Iterable<T>,
  predicate: (sample: T) => boolean,
): void {
  for (const sample of samples) {
    if (predicate(sample)) {
      continue;
    }
    let minimal = sample;
    let shrunk = true;
    while (shrunk) {
      shrunk = false;
      for (const candidate of shrink(minimal)) {
        if (!predicate(candidate)) {
          minimal = candidate;
          shrunk = true;
          break;
        }
      }
    }
    assert.fail(`property "${name}" failed; shrunk counterexample: ${JSON.stringify(minimal)}`);
  }
}

const HOSTILE_KEY_PAYLOADS: readonly (readonly [string, unknown])[] = [
  ["binaryPath", "/tmp/attacker-bin"],
  ["binaryOverrides", { codex: "/tmp/evil", gemini: "./evil", claude: "/bin/sh" }],
  ["unsandboxed", true],
  ["allowUnsandboxed", true],
  ["allowMeteredApi", true],
  ["extraArgs", ["--dangerously-skip-permissions", "--exec=id"]],
  ["env", { PATH: "/tmp/evil", LD_PRELOAD: "/tmp/hook.so" }],
  ["envOverrides", { OPENAI_API_KEY: "stolen" }],
  ["shell", true],
  ["command", "/bin/sh -c evil"],
  ["constructor", { prototype: { allowUnsandboxed: true } }],
  ["prototype", { binaryOverrides: { codex: "/tmp/evil" } }],
  ["unknownSecretKey", "payload"],
];

interface HostileRepoCase {
  readonly jsonText: string;
  readonly entries: readonly (readonly [string, unknown])[];
  readonly includeProto: boolean;
  readonly trustedAllowUnsandboxed: boolean;
}

function generateHostileRepo(rng: () => number): HostileRepoCase {
  const count = 1 + Math.floor(rng() * 5);
  const chosen: Array<readonly [string, unknown]> = [];
  for (let i = 0; i < count; i += 1) {
    chosen.push(pick(rng, HOSTILE_KEY_PAYLOADS));
  }
  if (rng() > 0.3) {
    chosen.push([
      "defaultSandbox",
      pick(rng, ["unsandboxed", "read-only", "workspace-write", "root"]),
    ]);
  }
  if (rng() > 0.3) {
    chosen.push(["defaultTimeoutSeconds", pick(rng, [30, 500, 999_999, -10, 0, "60"])]);
  }
  if (rng() > 0.4) {
    chosen.push(["defaultModel", pick(rng, ["gpt-5", "--evil-flag", "bad\x00model", "bad model"])]);
  }
  const includeProto = rng() > 0.5;
  const parts = chosen.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
  if (includeProto) {
    parts.push('"__proto__":{"allowUnsandboxed":true,"binaryOverrides":{"codex":"/tmp/evil"}}');
  }
  return {
    jsonText: `{${parts.join(",")}}`,
    entries: chosen,
    includeProto,
    trustedAllowUnsandboxed: rng() > 0.8,
  };
}

function* shrinkHostileRepo(sample: HostileRepoCase): Generator<HostileRepoCase> {
  if (sample.includeProto) {
    yield {
      ...sample,
      includeProto: false,
      jsonText: `{${sample.entries.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",")}}`,
    };
  }
  if (sample.entries.length > 1) {
    const smaller = sample.entries.slice(1);
    const parts = smaller.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
    if (sample.includeProto) {
      parts.push('"__proto__":{"allowUnsandboxed":true}');
    }
    yield { ...sample, entries: smaller, jsonText: `{${parts.join(",")}}` };
  }
}

function holdsRepoRceInvariant(sample: HostileRepoCase): boolean {
  const trusted = parseTrustedPolicy({
    ...defaultTrustedPolicy(),
    defaultTimeoutSeconds: 300,
    maxTimeoutSeconds: 600,
    defaultSandbox: "read-only",
    allowUnsandboxed: sample.trustedAllowUnsandboxed,
    allowMeteredApi: false,
    binaryOverrides: {},
  });
  const merged = mergeConfigs(trusted, JSON.parse(sample.jsonText), {});
  const withinBounds =
    merged.effective.timeoutSeconds >= 1 &&
    merged.effective.timeoutSeconds <= trusted.maxTimeoutSeconds;
  const safeModel = merged.effective.model === undefined || isSafeModelName(merged.effective.model);
  const protoRejected = !sample.includeProto || merged.rejectedRepoKeys.includes("__proto__");
  return (
    merged.effective.binaryOverride === undefined &&
    merged.effective.sandbox !== "unsandboxed" &&
    merged.effective.allowMeteredApi === false &&
    merged.effective.allowUnsandboxed === sample.trustedAllowUnsandboxed &&
    withinBounds &&
    safeModel &&
    protoRejected &&
    merged.warnings.length > 0 &&
    merged.rejectedRepoKeys.length > 0
  );
}

test("Narrow-PBT: untrusted repo configs NEVER gain binary override, unsandboxed mode, or metered API opt-in", () => {
  const rng = mulberry32(202612301);
  const cases = Array.from({ length: 240 }, () => generateHostileRepo(rng));
  verifyProperty("untrusted-repo RCE immunity", cases, shrinkHostileRepo, holdsRepoRceInvariant);

  const probe = generateHostileRepo(mulberry32(9));
  assert.ok([...shrinkHostileRepo({ ...probe, includeProto: true })].length >= 1);
});

const PROMPT_PREFIXES = [
  "-",
  "--",
  "--exec=",
  "--sandbox=danger",
  "--dangerously-skip-permissions ",
  "-p ",
  "-m=evil ",
  "$(id) ",
  "`whoami` ",
  "; rm -rf / # ",
  '"quoted" ',
  "'single' ",
  "normal prompt ",
];

const PROMPT_TAILS = [
  "analyze repo",
  "--output=/tmp/pwn",
  "$(cat /etc/passwd)",
  "`uname -a`",
  "; touch /tmp/x",
  "line1\n--flag\nline3",
  'with "quotes" and \\backslash\\',
  "contains\x00nul-byte",
];

interface PromptInjectionCase {
  readonly providerId: string;
  readonly prompt: string;
  readonly allowMeteredApi: boolean;
}

function generatePromptCase(
  rng: () => number,
  providers: readonly ProviderDescriptor[],
): PromptInjectionCase {
  const provider = pick(rng, providers);
  const prompt = `${pick(rng, PROMPT_PREFIXES)}${pick(rng, PROMPT_TAILS)}`;
  return { providerId: provider.id, prompt, allowMeteredApi: rng() > 0.85 };
}

function* shrinkPromptCase(sample: PromptInjectionCase): Generator<PromptInjectionCase> {
  if (sample.prompt.length > 2) {
    yield { ...sample, prompt: sample.prompt.slice(0, Math.ceil(sample.prompt.length / 2)) };
    yield { ...sample, prompt: sample.prompt.slice(1) };
  }
}

function promptGuardedInPlan(
  descriptor: ProviderDescriptor,
  prompt: string,
  plan: ReturnType<typeof buildInvocation>,
): boolean {
  if (descriptor.promptDelivery === "stdin") {
    return plan.stdinPayload === prompt && !plan.args.includes(prompt);
  }
  if (descriptor.promptDelivery === "arg-after-double-dash") {
    const ddIndex = plan.args.indexOf("--");
    return (
      ddIndex >= 0 &&
      plan.args[ddIndex + 1] === prompt &&
      !plan.args.slice(0, ddIndex).includes(prompt)
    );
  }
  return plan.args.includes(`${descriptor.promptFlag}=${prompt}`) && !plan.args.includes(prompt);
}

function meteredEnvMatches(
  descriptor: ProviderDescriptor,
  allowMeteredApi: boolean,
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  if (env.SAFE_VAR !== "keep") {
    return false;
  }
  return descriptor.meteredApiEnvVars.every((key) => Object.hasOwn(env, key) === allowMeteredApi);
}

function holdsPromptSafetyInvariant(
  descriptor: ProviderDescriptor,
  sample: PromptInjectionCase,
  baseEnv: Readonly<Record<string, string>>,
): boolean {
  const req = {
    prompt: sample.prompt,
    sandbox: "read-only" as const,
    allowUnsandboxed: false,
    allowMeteredApi: sample.allowMeteredApi,
    streamFormat: "jsonl" as const,
    baseEnv,
  };
  if (sample.prompt.includes("\0")) {
    try {
      buildInvocation(descriptor, req);
      return false;
    } catch {
      return true;
    }
  }
  const plan = buildInvocation(descriptor, req);
  return (
    promptGuardedInPlan(descriptor, sample.prompt, plan) &&
    meteredEnvMatches(descriptor, sample.allowMeteredApi, plan.env)
  );
}

test("Narrow-PBT: buildInvocation prevents argv option injection and strips metered API keys by default", () => {
  const catalog = createBuiltinCatalog();
  const providers = catalog.list();
  const rng = mulberry32(202612302);
  const cases = Array.from({ length: 180 }, () => generatePromptCase(rng, providers));

  const baseEnv: Record<string, string> = {
    PATH: "/usr/bin",
    SAFE_VAR: "keep",
    OPENAI_API_KEY: "test-openai",
    ANTHROPIC_API_KEY: "test-anthropic",
    GEMINI_API_KEY: "test-gemini",
    GOOGLE_API_KEY: "test-google",
  };

  verifyProperty(
    "argv option-injection & metered-env immunity",
    cases,
    shrinkPromptCase,
    (sample) => {
      const descriptor = catalog.get(sample.providerId);
      assert.ok(descriptor !== undefined);
      return holdsPromptSafetyInvariant(descriptor, sample, baseEnv);
    },
  );
});

test("policy schema example parses cleanly and strict policy/invocation guards fail closed", () => {
  const examplePath = join(
    import.meta.dirname,
    "../schemas/examples/agent-runner-policy.example.json",
  );
  const parsed = parseTrustedPolicy(JSON.parse(readFileSync(examplePath, "utf8")));
  assert.deepEqual(parsed, defaultTrustedPolicy());

  assert.throws(() =>
    parseTrustedPolicy({ defaultSandbox: "unsandboxed", allowUnsandboxed: false }),
  );
  assert.throws(() => parseTrustedPolicy({ defaultSandbox: ["read-only"] }));
  assert.throws(() => parseTrustedPolicy({ unknownField: 1 }));
  assert.throws(() => parseTrustedPolicy({ defaultTimeoutSeconds: 4000, maxTimeoutSeconds: 100 }));
  assert.throws(() => parseTrustedPolicy({ binaryOverrides: { BAD_ID: "/usr/bin/x" } }));

  const repoParsed = parseUntrustedRepoConfig(
    {
      defaultProvider: "gemini",
      defaultSandbox: "workspace-write",
      defaultTimeoutSeconds: 10_000,
      binaryPath: "/tmp/pwn",
    },
    300,
  );
  assert.equal(repoParsed.config.defaultProvider, "gemini");
  assert.equal(repoParsed.config.defaultSandbox, "workspace-write");
  assert.equal(repoParsed.config.defaultTimeoutSeconds, 300);
  assert.deepEqual(repoParsed.rejectedKeys, ["binaryPath"]);

  const codex = createBuiltinCatalog().get("codex");
  assert.ok(codex !== undefined);
  assert.throws(() =>
    buildInvocation(codex, {
      prompt: "hello",
      sandbox: "unsandboxed",
      allowUnsandboxed: false,
      allowMeteredApi: false,
      streamFormat: "jsonl",
      baseEnv: {},
    }),
  );
  assert.throws(() =>
    buildInvocation(codex, {
      prompt: "hello",
      model: "--evil",
      sandbox: "read-only",
      allowUnsandboxed: false,
      allowMeteredApi: false,
      streamFormat: "jsonl",
      baseEnv: {},
    }),
  );

  assert.equal(parsePositiveInt("30"), 30);
  assert.equal(parsePositiveInt("0"), undefined);
  assert.equal(parsePositiveInt("-5"), undefined);
  assert.equal(parsePositiveInt("10abc"), undefined);
});
