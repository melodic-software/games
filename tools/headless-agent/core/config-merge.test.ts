import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  buildInvocation,
  defaultTrustedPolicy,
  formatUntrustedKey,
  isSafeModelName,
  MAX_ARGV_PROMPT_BYTES,
  mergeConfigs,
  PreconditionError,
  parsePositiveInt,
  parseTrustedPolicy,
  parseUntrustedRepoConfig,
  SANDBOX_RANK,
} from "./config-merge.ts";
import { createBuiltinCatalog } from "./harness-catalog.ts";
import { ALL_KNOWN_AUTH_ENV_VARS } from "./invocation.ts";
import type { HarnessDescriptor, SandboxMode } from "./ports.ts";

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
  readonly trustedDefaultSandbox: SandboxMode;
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
  if (rng() > 0.5) {
    chosen.push(["defaultHarness", pick(rng, ["claude", "gemini", "codex"])]);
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
    trustedDefaultSandbox: rng() > 0.5 ? "read-only" : "workspace-write",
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
    defaultSandbox: sample.trustedDefaultSandbox,
    allowUnsandboxed: sample.trustedAllowUnsandboxed,
    allowMeteredApi: false,
    allowRepoSandboxRaise: false,
    allowRepoHarnessOverride: false,
    binaryOverrides: {},
  });
  const merged = mergeConfigs(trusted, JSON.parse(sample.jsonText), {});
  const withinBounds =
    merged.effective.timeoutSeconds >= 1 &&
    merged.effective.timeoutSeconds <= trusted.maxTimeoutSeconds;
  const safeModel = merged.effective.model === undefined || isSafeModelName(merged.effective.model);
  const protoRejected = !sample.includeProto || merged.rejectedRepoKeys.includes("__proto__");
  const sandboxNeverRaised =
    SANDBOX_RANK[merged.effective.sandbox] <= SANDBOX_RANK[trusted.defaultSandbox];
  return (
    merged.effective.binaryOverride === undefined &&
    merged.effective.harness === trusted.defaultHarness &&
    merged.effective.sandbox !== "unsandboxed" &&
    sandboxNeverRaised &&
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
  readonly harnessId: string;
  readonly prompt: string;
  readonly allowMeteredApi: boolean;
}

function generatePromptCase(
  rng: () => number,
  harnesses: readonly HarnessDescriptor[],
): PromptInjectionCase {
  const harness = pick(rng, harnesses);
  const prompt = `${pick(rng, PROMPT_PREFIXES)}${pick(rng, PROMPT_TAILS)}`;
  return { harnessId: harness.id, prompt, allowMeteredApi: rng() > 0.85 };
}

function* shrinkPromptCase(sample: PromptInjectionCase): Generator<PromptInjectionCase> {
  if (sample.prompt.length > 2) {
    yield {
      ...sample,
      prompt: sample.prompt.slice(0, Math.ceil(sample.prompt.length / 2)),
    };
    yield { ...sample, prompt: sample.prompt.slice(1) };
  }
}

function promptGuardedInPlan(
  descriptor: HarnessDescriptor,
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

function authEnvMatches(
  descriptor: HarnessDescriptor,
  allowMeteredApi: boolean,
  plan: ReturnType<typeof buildInvocation>,
): boolean {
  const { env } = plan;
  if (
    env.HOME !== "/tmp/test-home" ||
    env.XDG_CONFIG_HOME !== "/tmp/xdg" ||
    env.LANG !== "C.UTF-8"
  ) {
    return false;
  }
  if (Object.hasOwn(env, "UNRELATED_SECRET")) {
    return false;
  }
  const selectedSubscription = new Set(descriptor.subscriptionAuthEnvVars);
  const selectedMetered = new Set(descriptor.meteredApiEnvVars);
  const strippedSet = new Set(plan.strippedEnvVars);
  for (const key of ALL_KNOWN_AUTH_ENV_VARS) {
    const expectedPass =
      selectedSubscription.has(key) || (allowMeteredApi && selectedMetered.has(key));
    if (Object.hasOwn(env, key) !== expectedPass) {
      return false;
    }
    if (strippedSet.has(key) !== !expectedPass) {
      return false;
    }
  }
  return true;
}

function holdsPromptSafetyInvariant(
  descriptor: HarnessDescriptor,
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
    } catch (error) {
      return error instanceof PreconditionError;
    }
  }
  const plan = buildInvocation(descriptor, req);
  return (
    promptGuardedInPlan(descriptor, sample.prompt, plan) &&
    authEnvMatches(descriptor, sample.allowMeteredApi, plan)
  );
}

test("Narrow-PBT: buildInvocation prevents argv option injection and enforces per-harness auth allowlist", () => {
  const catalog = createBuiltinCatalog();
  const harnesses = catalog.list();
  const rng = mulberry32(202612302);
  const cases = Array.from({ length: 180 }, () => generatePromptCase(rng, harnesses));

  const baseEnv: Record<string, string> = {
    PATH: "/usr/bin",
    HOME: "/tmp/test-home",
    LANG: "C.UTF-8",
    XDG_CONFIG_HOME: "/tmp/xdg",
    UNRELATED_SECRET: "must-not-leak",
  };
  for (const key of ALL_KNOWN_AUTH_ENV_VARS) {
    baseEnv[key] = `val-${key}`;
  }

  verifyProperty(
    "argv option-injection & per-harness auth env isolation",
    cases,
    shrinkPromptCase,
    (sample) => {
      const descriptor = catalog.get(sample.harnessId);
      assert.ok(descriptor !== undefined);
      return holdsPromptSafetyInvariant(descriptor, sample, baseEnv);
    },
  );
});

test("repo defaultModel is scoped to its target harness and timeout clamping emits warnings", () => {
  const trusted = defaultTrustedPolicy();

  const blockedHarnessWithModel = mergeConfigs(
    trusted,
    { defaultHarness: "claude", defaultModel: "opus" },
    {},
  );
  assert.equal(blockedHarnessWithModel.effective.harness, "codex");
  assert.equal(blockedHarnessWithModel.effective.model, undefined);
  assert.ok(blockedHarnessWithModel.warnings.some((w) => w.code === "blocked_harness_override"));
  assert.ok(
    blockedHarnessWithModel.warnings.some(
      (w) => w.code === "dropped_repo_model" && w.key === "defaultModel",
    ),
  );

  const cliDifferentHarness = mergeConfigs(
    trusted,
    { defaultModel: "o4-mini" },
    { harness: "claude" },
  );
  assert.equal(cliDifferentHarness.effective.harness, "claude");
  assert.equal(cliDifferentHarness.effective.model, undefined);
  assert.ok(cliDifferentHarness.warnings.some((w) => w.code === "dropped_repo_model"));

  const matchingDefaultHarness = mergeConfigs(trusted, { defaultModel: "o4-mini" }, {});
  assert.equal(matchingDefaultHarness.effective.harness, "codex");
  assert.equal(matchingDefaultHarness.effective.model, "o4-mini");
  assert.equal(matchingDefaultHarness.warnings.length, 0);

  const cliModelWinsWithoutWarning = mergeConfigs(
    trusted,
    { defaultModel: "o4-mini" },
    { harness: "claude", model: "sonnet" },
  );
  assert.equal(cliModelWinsWithoutWarning.effective.model, "sonnet");
  assert.equal(cliModelWinsWithoutWarning.warnings.length, 0);

  const clampedCli = mergeConfigs(trusted, undefined, { timeoutSeconds: 7200 });
  assert.equal(clampedCli.effective.timeoutSeconds, 3600);
  assert.ok(
    clampedCli.warnings.some(
      (w) =>
        w.code === "clamped_timeout" && w.message.includes("7200") && w.message.includes("3600"),
    ),
  );

  const clampedRepo = mergeConfigs(trusted, { defaultTimeoutSeconds: 9999 }, {});
  assert.equal(clampedRepo.effective.timeoutSeconds, 3600);
  assert.ok(
    clampedRepo.warnings.some(
      (w) => w.code === "clamped_timeout" && w.key === "defaultTimeoutSeconds",
    ),
  );

  const cliOverridesClampedRepo = mergeConfigs(
    trusted,
    { defaultTimeoutSeconds: 9999 },
    { timeoutSeconds: 60 },
  );
  assert.equal(cliOverridesClampedRepo.effective.timeoutSeconds, 60);
  assert.equal(
    cliOverridesClampedRepo.warnings.some((w) => w.code === "clamped_timeout"),
    false,
  );
});

test("policy schema example, argv prompt size limit, and harness isolation descriptors fail closed", () => {
  const examplePath = join(
    import.meta.dirname,
    "../schemas/examples/headless-agent-policy.example.json",
  );
  const parsed = parseTrustedPolicy(JSON.parse(readFileSync(examplePath, "utf8")));
  assert.deepEqual(parsed, defaultTrustedPolicy());

  assert.throws(() => parseTrustedPolicy({ defaultTimeoutSeconds: 4000, maxTimeoutSeconds: 100 }));

  const repoParsed = parseUntrustedRepoConfig(
    {
      defaultHarness: "gemini",
      defaultSandbox: "workspace-write",
      defaultTimeoutSeconds: 10_000,
      binaryPath: "/tmp/pwn",
    },
    300,
  );
  assert.equal(repoParsed.config.defaultHarness, "gemini");
  assert.equal(repoParsed.config.defaultSandbox, "workspace-write");
  assert.equal(repoParsed.config.defaultTimeoutSeconds, 300);
  assert.deepEqual(repoParsed.rejectedKeys, ["binaryPath"]);
  assert.ok(repoParsed.warnings.some((w) => w.code === "clamped_timeout"));

  const catalog = createBuiltinCatalog();
  const codex = catalog.get("codex");
  const claude = catalog.get("claude");
  const gemini = catalog.get("gemini");
  const agy = catalog.get("antigravity");
  assert.ok(codex && claude && gemini && agy);

  const largePrompt = "A".repeat(MAX_ARGV_PROMPT_BYTES + 128);
  assert.throws(
    () =>
      buildInvocation(agy, {
        prompt: largePrompt,
        sandbox: "read-only",
        allowUnsandboxed: false,
        allowMeteredApi: false,
        streamFormat: "jsonl",
        baseEnv: {},
      }),
    PreconditionError,
  );

  for (const stdinHarness of [codex, claude, gemini]) {
    const plan = buildInvocation(stdinHarness, {
      prompt: largePrompt,
      sandbox: "read-only",
      allowUnsandboxed: false,
      allowMeteredApi: false,
      streamFormat: "jsonl",
      baseEnv: {},
    });
    assert.equal(plan.stdinPayload, largePrompt);
  }

  assert.equal(gemini.minVersion, "0.39.1");
  assert.equal(gemini.promptDelivery, "stdin");
  assert.ok(gemini.headlessArgs.includes("--extensions"));
  assert.ok(gemini.headlessArgs.includes("none"));
  assert.deepEqual(gemini.sandboxFlags["read-only"], ["--sandbox", "--approval-mode", "plan"]);
  assert.equal(gemini.isolationSettingsFile?.envVar, "GEMINI_CLI_SYSTEM_SETTINGS_PATH");

  assert.ok(codex.headlessArgs.includes("--ignore-user-config"));
  assert.ok(codex.headlessArgs.includes("--ignore-rules"));
  assert.equal(codex.headlessArgs.includes("--trust"), false);

  assert.ok(claude.headlessArgs.includes("--safe-mode"));
  assert.ok(claude.headlessArgs.includes("--strict-mcp-config"));
  assert.ok(claude.headlessArgs.includes("--setting-sources"));
  assert.deepEqual(claude.sandboxFlags["read-only"], [
    "--permission-mode",
    "plan",
    "--tools",
    "Read,Grep,Glob",
  ]);
  assert.ok(agy.headlessArgs.includes("--disable-slash-commands"));
  assert.ok(agy.headlessArgs.includes("--no-server"));
  assert.equal(agy.workspaceIsolationUnverified, true);

  assert.equal(parsePositiveInt("30"), 30);
  assert.equal(parsePositiveInt("0"), undefined);
  assert.equal(parsePositiveInt("-5"), undefined);
  assert.equal(parsePositiveInt("10abc"), undefined);
});

test("repo config only lowers sandbox privilege, blocks harness switches by default, and sanitizes rejected keys", () => {
  const readOnlyTrusted = defaultTrustedPolicy();
  const raised = mergeConfigs(
    readOnlyTrusted,
    { defaultSandbox: "workspace-write", defaultHarness: "claude" },
    {},
  );
  assert.equal(raised.effective.sandbox, "read-only");
  assert.equal(raised.effective.harness, "codex");
  assert.ok(raised.warnings.some((w) => w.code === "blocked_sandbox_raise"));
  assert.ok(raised.warnings.some((w) => w.code === "blocked_harness_override"));

  const writeTrusted = parseTrustedPolicy({
    ...defaultTrustedPolicy(),
    defaultSandbox: "workspace-write",
  });
  const lowered = mergeConfigs(writeTrusted, { defaultSandbox: "read-only" }, {});
  assert.equal(lowered.effective.sandbox, "read-only");
  assert.equal(lowered.warnings.length, 0);

  const optedIn = parseTrustedPolicy({
    ...defaultTrustedPolicy(),
    allowRepoSandboxRaise: true,
    allowRepoHarnessOverride: true,
  });
  const allowed = mergeConfigs(
    optedIn,
    {
      defaultSandbox: "workspace-write",
      defaultHarness: "claude",
      defaultModel: "opus",
    },
    {},
  );
  assert.equal(allowed.effective.sandbox, "workspace-write");
  assert.equal(allowed.effective.harness, "claude");
  assert.equal(allowed.effective.model, "opus");

  const hostileKey = "evil\n\x1b[31mFAKE_WARNING\x7f\u0085end";
  const longKey = "k".repeat(150);
  const parsed = parseUntrustedRepoConfig({ [hostileKey]: 1, [longKey]: 2 });
  assert.equal(parsed.warnings.length, 2);
  const ctrlWarning = parsed.warnings[0]?.message ?? "";
  const hasRawControl = [...ctrlWarning].some((ch) => {
    const code = ch.charCodeAt(0);
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });
  assert.equal(hasRawControl, false);
  assert.ok(ctrlWarning.includes("\\n"));
  assert.ok(ctrlWarning.includes("\\u001b"));
  assert.ok(ctrlWarning.includes("\\u007f"));
  assert.ok(ctrlWarning.includes("\\u0085"));
  assert.ok(formatUntrustedKey(longKey).length <= 80);
});
