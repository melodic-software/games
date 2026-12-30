import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
  const coreFiles = readdirSync(import.meta.dirname).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
  );
  assert.ok(coreFiles.includes("preflight.ts"));
  for (const file of coreFiles) {
    const source = readFileSync(join(import.meta.dirname, file), "utf8");
    assert.doesNotMatch(source, /\bimport\s*\(/);
    assert.doesNotMatch(source, /\brequire\s*\(/);
    assert.doesNotMatch(source, /["']node:/);
    for (const match of source.matchAll(
      /(?:^|[^\w$])(?:import|export)\s+[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/gm,
    )) {
      const specifier = match[1] as string;
      assert.ok(
        specifier.startsWith("./") && !specifier.includes(".."),
        `${file} must not import external or parent module "${specifier}"`,
      );
    }
  }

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

test("rejects duplicate IDs, empty fields, missing preferred fallback/tradeOff, bare installHint, and control chars before probing", async () => {
  let probesRun = 0;
  const countingProbe = (): ProbeResult => {
    probesRun += 1;
    return { available: true };
  };
  const validSpec: DependencySpec = {
    id: "gh",
    name: "gh",
    mode: "required_fail_fast",
    purpose: "GitHub CLI",
    installHint: "brew install gh",
    probe: countingProbe,
  };

  await assert.rejects(runPreflight([validSpec, { ...validSpec }]), /Duplicate dependency spec id/);

  const otherValid: DependencySpec = { ...validSpec, id: "other" };
  const invalidCases: DependencySpec[] = [
    { ...otherValid, id: "   " },
    { ...otherValid, name: "" },
    { ...otherValid, purpose: "\t" },
    { ...otherValid, installHint: "" },
    { ...otherValid, installHint: "   " },
    { ...otherValid, installHint: "Install:   " },
    { ...otherValid, id: "gh\nspoof" },
    { ...otherValid, name: "gh\x1b[31m" },
    { ...otherValid, installHint: "brew install gh\r\nrm -rf /" },
    {
      id: "pref-empty-fb",
      name: "gitleaks",
      mode: "preferred_graceful_degrade",
      purpose: "secret scanning",
      installHint: "brew install gitleaks",
      fallback: "   ",
      tradeOff: "skips RE2",
      probe: countingProbe,
    },
    {
      id: "pref-undef-fb",
      name: "gitleaks",
      mode: "preferred_graceful_degrade",
      purpose: "secret scanning",
      installHint: "brew install gitleaks",
      fallback: undefined as unknown as string,
      tradeOff: "skips RE2",
      probe: countingProbe,
    },
    {
      id: "pref-empty-tradeoff",
      name: "gitleaks",
      mode: "preferred_graceful_degrade",
      purpose: "secret scanning",
      installHint: "brew install gitleaks",
      fallback: "bundled catalog",
      tradeOff: "",
      probe: countingProbe,
    },
    {
      id: "pref-ctrl-tradeoff",
      name: "gitleaks",
      mode: "preferred_graceful_degrade",
      purpose: "secret scanning",
      installHint: "brew install gitleaks",
      fallback: "bundled catalog",
      tradeOff: "slower\x07beep",
      probe: countingProbe,
    },
  ];

  for (const invalidSpec of invalidCases) {
    await assert.rejects(runPreflight([validSpec, invalidSpec]), /Invalid dependency spec/);
  }
  assert.equal(probesRun, 0);

  assert.throws(
    () =>
      formatMissingDependency({
        id: "gh",
        name: "gh",
        mode: "required_fail_fast",
        purpose: "CLI",
        reason: "missing",
        installHint: "Install:  ",
        exitCode: EXIT_PRECONDITION,
      }),
    /non-empty installation instructions/,
  );
  assert.throws(
    () =>
      formatCapabilityAdvisory({
        code: "preferred_unavailable",
        preferred: "gitleaks",
        fallback: "catalog",
        reason: "missing",
        tradeOff: "no RE2",
        installHint: "  ",
      }),
    /non-empty installation instructions/,
  );
});

test("sanitizes ANSI escapes and control chars in probe details, thrown errors, and direct formatter calls, and handles malformed ProbeResult", async () => {
  const hasControl = (text: string): boolean => {
    for (let idx = 0; idx < text.length; idx += 1) {
      const code = text.charCodeAt(idx);
      if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
        return true;
      }
    }
    return false;
  };

  const specs: DependencySpec[] = [
    {
      id: "first-degraded",
      name: "gitleaks",
      mode: "preferred_graceful_degrade",
      purpose: "scanning",
      installHint: "brew install gitleaks",
      fallback: "bundled catalog",
      tradeOff: "skips RE2 heuristics",
      probe: () => ({
        available: false,
        detail: "\x1b[31mred error\x1b[0m\r\nspoofed line\x07",
      }),
    },
    {
      id: "second-thrown",
      name: "ffmpeg",
      mode: "required_fail_fast",
      purpose: "video decoding",
      installHint: "apt install ffmpeg",
      probe: () => {
        throw new Error("\x1b]0;evil-title\x07boom\nnext\x7fline");
      },
    },
    {
      id: "third-malformed",
      name: "tesseract",
      mode: "opt_in_fail_fast",
      invoked: true,
      purpose: "OCR",
      installHint: "apt install tesseract-ocr",
      probe: () => null as unknown as ProbeResult,
    },
  ];

  const outcome = await runPreflight(specs);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.exitCode, EXIT_PRECONDITION);
  assert.deepEqual(
    outcome.checks.map((item) => item.id),
    ["first-degraded", "second-thrown", "third-malformed"],
  );
  assert.deepEqual(
    outcome.missing.map((item) => item.id),
    ["second-thrown", "third-malformed"],
  );
  assert.equal(outcome.advisories.length, 1);

  const advisory = outcome.advisories[0] as CapabilityAdvisory;
  assert.equal(hasControl(advisory.reason), false);
  assert.equal(advisory.reason, "red error spoofed line");

  const formattedAdvisory = formatCapabilityAdvisory({
    ...advisory,
    preferred: "\x1b[33mgitleaks\x1b[0m",
    fallback: "catalog\nspoof",
    tradeOff: "slower\r\x07mode",
  });
  assert.equal(hasControl(formattedAdvisory), false);
  assert.ok(formattedAdvisory.includes("gitleaks"));
  assert.ok(formattedAdvisory.includes("catalog spoof"));

  const thrownFailure = outcome.missing[0];
  const malformedFailure = outcome.missing[1];
  assert.ok(thrownFailure && malformedFailure);
  assert.equal(hasControl(thrownFailure.reason), false);
  assert.equal(thrownFailure.reason, "boom nextline");
  assert.equal(malformedFailure.reason, "probe returned a malformed result");

  const formattedMissing = formatMissingDependency({
    ...thrownFailure,
    name: "ffmpeg\x1b[1m\nfake",
    purpose: "video\rdecode",
    installHint: "apt install\tffmpeg\x1b[0m",
  });
  const missingLines = formattedMissing.split("\n");
  assert.equal(missingLines.length, 2);
  assert.equal(hasControl(missingLines[0] as string), false);
  assert.equal(hasControl(missingLines[1] as string), false);
  assert.equal(missingLines[1], "Install: apt install ffmpeg");
});

test("preserves exact spec evaluation ordering across checks, advisories, and missing arrays", async () => {
  const order: string[] = [];
  const specs: DependencySpec[] = [
    {
      id: "alpha",
      name: "alpha",
      mode: "preferred_graceful_degrade",
      purpose: "first",
      installHint: "brew install alpha",
      fallback: "fallback-a",
      tradeOff: "tradeoff-a",
      probe: async () => {
        order.push("alpha");
        return { available: false, detail: "missing alpha" };
      },
    },
    {
      id: "beta",
      name: "beta",
      mode: "opt_in_fail_fast",
      invoked: false,
      purpose: "second",
      installHint: "brew install beta",
      probe: () => {
        order.push("beta");
        return { available: false };
      },
    },
    {
      id: "gamma",
      name: "gamma",
      mode: "required_fail_fast",
      purpose: "third",
      installHint: "brew install gamma",
      probe: async () => {
        order.push("gamma");
        return { available: true, version: "2.0.0" };
      },
    },
    {
      id: "delta",
      name: "delta",
      mode: "preferred_graceful_degrade",
      purpose: "fourth",
      installHint: "brew install delta",
      fallback: "fallback-d",
      tradeOff: "tradeoff-d",
      probe: () => {
        order.push("delta");
        return { available: false, detail: "missing delta" };
      },
    },
  ];

  const outcome = await runPreflight(specs);
  assert.equal(outcome.ok, true);
  assert.deepEqual(order, ["alpha", "gamma", "delta"]);
  assert.deepEqual(
    outcome.checks.map((item) => [item.id, item.status]),
    [
      ["alpha", "degraded"],
      ["beta", "skipped"],
      ["gamma", "available"],
      ["delta", "degraded"],
    ],
  );
  assert.deepEqual(
    outcome.advisories.map((item) => item.preferred),
    ["alpha", "delta"],
  );
});
