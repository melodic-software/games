import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import * as subpathExports from "@melodic-software/command-runtime/preflight";

import {
  type CapabilityAdvisory,
  type DependencyCheck,
  type DependencySpec,
  EXIT_PRECONDITION,
  formatCapabilityAdvisory,
  formatMissingDependency,
  type ProbeResult,
  runPreflight,
} from "./preflight.ts";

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

function pick<Item>(rng: () => number, items: readonly Item[]): Item {
  return items[nextInt(rng, 0, items.length - 1)] as Item;
}

const depNames = [
  "gh",
  "ffmpeg",
  "tesseract",
  "gitleaks",
  "ripgrep",
  "jq",
  "fd",
  "sqlite3",
  "uv",
  "biome",
] as const;

const installTemplates = [
  "brew install {name}",
  "apt install {name}",
  "Install: brew install {name}",
  "install: winget install {name}",
  "mise use {name}",
] as const;

const fallbackLabels = [
  "bundled JS catalog",
  "conditional ETag polling",
  "REST archive download",
  "in-process fallback",
] as const;

const tradeOffLabels = [
  "increases detection latency",
  "skips native RE2 heuristics",
  "transfers raw archive bytes",
  "runs single-threaded in Node",
] as const;

const failureDetails = [
  "not found on PATH",
  "exit 127",
  "permission denied",
  "subcommand unsupported",
  "",
] as const;

const allModes = ["required_fail_fast", "preferred_graceful_degrade", "opt_in_fail_fast"] as const;

interface GeneratedSpecCase {
  readonly spec: DependencySpec;
  readonly available: boolean;
  readonly invoked: boolean;
  readonly probeCalled: () => number;
}

interface SpecOverrides {
  readonly mode?: DependencySpec["mode"];
  readonly available?: boolean;
  readonly invoked?: boolean;
}

function generateSpec(
  rng: () => number,
  index: number,
  overrides: SpecOverrides = {},
): GeneratedSpecCase {
  const mode = overrides.mode ?? pick(rng, allModes);
  const baseName = pick(rng, depNames);
  const name = `${baseName}-${index}`;
  const id = `dep-${index}`;
  const available = overrides.available ?? rng() < 0.5;
  const invoked = mode === "opt_in_fail_fast" ? (overrides.invoked ?? rng() < 0.5) : true;
  const installHint = pick(rng, installTemplates).replace("{name}", baseName);
  const purpose = `capability ${index} for ${baseName}`;
  const isAsync = rng() < 0.5;
  const throwsOnMiss = !available && rng() < 0.25;
  const detail = pick(rng, failureDetails);
  let calls = 0;

  const probe = (): ProbeResult | Promise<ProbeResult> => {
    calls += 1;
    if (throwsOnMiss) {
      const error = new Error(detail || `${name} crashed`);
      if (isAsync) {
        return Promise.reject(error);
      }
      throw error;
    }
    const result: ProbeResult = available
      ? {
          available: true,
          version: `${nextInt(rng, 1, 9)}.${nextInt(rng, 0, 20)}.0`,
          resolvedPath: `/usr/local/bin/${baseName}`,
        }
      : detail.length > 0
        ? { available: false, detail }
        : { available: false };
    return isAsync ? Promise.resolve(result) : result;
  };

  if (mode === "required_fail_fast") {
    return {
      spec: { id, name, mode, purpose, installHint, probe },
      available,
      invoked: true,
      probeCalled: () => calls,
    };
  }
  if (mode === "opt_in_fail_fast") {
    return {
      spec: { id, name, mode, invoked, purpose, installHint, probe },
      available,
      invoked,
      probeCalled: () => calls,
    };
  }
  return {
    spec: {
      id,
      name,
      mode,
      purpose,
      installHint,
      fallback: `${pick(rng, fallbackLabels)} (${index})`,
      tradeOff: `${pick(rng, tradeOffLabels)} (${index})`,
      probe,
    },
    available,
    invoked: true,
    probeCalled: () => calls,
  };
}

function buildDegradedTrial(rng: () => number): GeneratedSpecCase[] {
  const count = nextInt(rng, 1, 8);
  const degradeIndex = nextInt(rng, 0, count - 1);
  const cases: GeneratedSpecCase[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    if (idx === degradeIndex) {
      cases.push(generateSpec(rng, idx, { mode: "preferred_graceful_degrade", available: false }));
      continue;
    }
    const mode = pick(rng, allModes);
    if (mode === "required_fail_fast") {
      cases.push(generateSpec(rng, idx, { mode, available: true }));
    } else if (mode === "opt_in_fail_fast") {
      const invoked = rng() < 0.5;
      cases.push(generateSpec(rng, idx, { mode, available: invoked || rng() < 0.5, invoked }));
    } else {
      cases.push(generateSpec(rng, idx, { mode }));
    }
  }
  return cases;
}

function assertAdvisoryMatches(
  generated: GeneratedSpecCase | undefined,
  advisory: CapabilityAdvisory,
): void {
  assert.ok(generated && generated.spec.mode === "preferred_graceful_degrade");
  assert.equal(advisory.code, "preferred_unavailable");
  assert.equal(advisory.preferred, generated.spec.name);
  assert.equal(advisory.fallback, generated.spec.fallback);
  assert.equal(advisory.tradeOff, generated.spec.tradeOff);
  assert.equal(advisory.installHint, generated.spec.installHint);
  assert.ok(advisory.reason.length > 0);

  const formatted = formatCapabilityAdvisory(advisory);
  assert.ok(formatted.includes("[preferred_unavailable]"));
  assert.ok(formatted.includes(advisory.preferred));
  assert.ok(formatted.includes(advisory.fallback));
  assert.ok(formatted.includes(advisory.tradeOff));
  assert.match(formatted, /Install:/i);
  assert.doesNotMatch(formatted, /Install:\s*Install:/i);
  assert.doesNotMatch(formatted, /\$\d/);
}

function buildAvailableTrial(rng: () => number): GeneratedSpecCase[] {
  const count = nextInt(rng, 0, 8);
  const cases: GeneratedSpecCase[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    const mode = pick(rng, allModes);
    if (mode === "opt_in_fail_fast") {
      const invoked = rng() < 0.5;
      cases.push(generateSpec(rng, idx, { mode, available: invoked, invoked }));
    } else {
      cases.push(generateSpec(rng, idx, { mode, available: true }));
    }
  }
  return cases;
}

function assertAvailableCheck(
  item: GeneratedSpecCase | undefined,
  check: DependencyCheck | undefined,
): void {
  assert.ok(item && check);
  if (item.spec.mode === "opt_in_fail_fast" && !item.invoked) {
    assert.equal(check.status, "skipped");
    assert.equal(item.probeCalled(), 0);
    return;
  }
  assert.equal(check.status, "available");
  assert.equal(item.probeCalled(), 1);
}

test("preflight module has zero external or node:* imports and resolves via package subpath", () => {
  const source = readFileSync(join(import.meta.dirname, "preflight.ts"), "utf8");
  assert.doesNotMatch(source, /(?:^|[^\w$])import\s+['"]/m);
  assert.doesNotMatch(source, /(?:^|[^\w$])(?:import|export)\s+[^;]*\bfrom\s*['"]/m);
  assert.doesNotMatch(source, /\bimport\s*\(/);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /["']node:/);

  assert.equal(subpathExports.EXIT_PRECONDITION, EXIT_PRECONDITION);
  assert.equal(subpathExports.runPreflight, runPreflight);
  assert.equal(subpathExports.formatMissingDependency, formatMissingDependency);
  assert.equal(subpathExports.formatCapabilityAdvisory, formatCapabilityAdvisory);
});

test("PBT (a): any missing required or invoked opt-in dependency always fails fast with exitCode 2 and Install hint", async () => {
  const rng = createPrng(0x15a001);
  for (let trial = 0; trial < 200; trial += 1) {
    const count = nextInt(rng, 1, 8);
    const failIndex = nextInt(rng, 0, count - 1);
    const failMode = pick(rng, ["required_fail_fast", "opt_in_fail_fast"] as const);
    const cases: GeneratedSpecCase[] = [];
    for (let idx = 0; idx < count; idx += 1) {
      const overrides: SpecOverrides =
        idx === failIndex ? { mode: failMode, available: false, invoked: true } : {};
      cases.push(generateSpec(rng, idx, overrides));
    }

    const outcome = await runPreflight(cases.map((item) => item.spec));
    const expectedMissing = cases.filter(
      (item) =>
        !item.available &&
        (item.spec.mode === "required_fail_fast" ||
          (item.spec.mode === "opt_in_fail_fast" && item.invoked)),
    );

    assert.equal(outcome.ok, false);
    assert.equal(outcome.exitCode, EXIT_PRECONDITION);
    assert.equal(outcome.exitCode, 2);
    assert.equal(outcome.missing.length, expectedMissing.length);
    assert.match(outcome.message, /Install:/i);
    assert.doesNotMatch(outcome.message, /Install:\s*Install:/i);
    assert.doesNotMatch(outcome.message, /\$\d/);

    for (const missingItem of outcome.missing) {
      assert.equal(missingItem.exitCode, 2);
      const formatted = formatMissingDependency(missingItem);
      assert.match(formatted, /Install:/i);
      assert.doesNotMatch(formatted, /Install:\s*Install:/i);
      assert.ok(formatted.includes(missingItem.name));
      assert.ok(formatted.includes(missingItem.purpose));
      assert.ok(outcome.message.includes(missingItem.name));
    }
  }
});

test("PBT (b): missing preferred dependencies with fallback always succeed with exitCode 0 and 1 advisory each", async () => {
  const rng = createPrng(0x15b002);
  for (let trial = 0; trial < 200; trial += 1) {
    const cases = buildDegradedTrial(rng);
    const outcome = await runPreflight(cases.map((item) => item.spec));
    const expectedDegraded = cases.filter(
      (item) => item.spec.mode === "preferred_graceful_degrade" && !item.available,
    );

    assert.equal(outcome.ok, true);
    assert.equal(outcome.exitCode, 0);
    assert.deepEqual(outcome.missing, []);
    assert.equal(outcome.advisories.length, expectedDegraded.length);

    for (let idx = 0; idx < expectedDegraded.length; idx += 1) {
      assertAdvisoryMatches(expectedDegraded[idx], outcome.advisories[idx] as CapabilityAdvisory);
    }
  }
});

test("PBT (c): all-available dependencies emit 0 advisories and uninvoked opt-in probes never run", async () => {
  const rng = createPrng(0x15c003);
  for (let trial = 0; trial < 200; trial += 1) {
    const cases = buildAvailableTrial(rng);
    const outcome = await runPreflight(cases.map((item) => item.spec));
    assert.equal(outcome.ok, true);
    assert.equal(outcome.exitCode, 0);
    assert.deepEqual(outcome.missing, []);
    assert.deepEqual(outcome.advisories, []);
    assert.equal(outcome.checks.length, cases.length);

    for (let idx = 0; idx < cases.length; idx += 1) {
      assertAvailableCheck(cases[idx], outcome.checks[idx]);
    }
  }
});
