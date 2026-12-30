import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { defaultPolicy } from "../core/policy.ts";
import type { BinaryProbePort } from "../core/ports.ts";
import { EXIT_MISSING_DEPENDENCY } from "../node/preflight.ts";
import { execSubprocess } from "../node/process-exec.ts";
import { type CliRuntime, runCli } from "./text-redactor.ts";

const CLI_SCRIPT = join(import.meta.dirname, "text-redactor.ts");

function makeRuntime(options: {
  readonly binaries?: Readonly<Record<string, string>>;
  readonly stdinText?: string;
}): {
  readonly rt: CliRuntime;
  readonly out: () => string;
  readonly err: () => string;
} {
  const stdoutBuf: string[] = [];
  const stderrBuf: string[] = [];
  const binaries = options.binaries ?? {};
  const probePort: BinaryProbePort = {
    locate: async (binary) => binaries[binary],
    checkVersion: async (binary) => {
      const resolvedPath = binaries[binary];
      return resolvedPath
        ? { found: true, resolvedPath, version: "1.0.0" }
        : { found: false, detail: `${binary} not found on PATH` };
    },
  };
  const rt: CliRuntime = {
    policy: defaultPolicy(),
    probePort,
    gitleaksPort: {
      id: "gitleaks",
      scanText: async () => [],
    },
    makeOcrPort: () => ({
      scanMedia: async (req) => ({
        inputPath: req.inputPath,
        mediaKind: "image",
        framesScanned: 1,
        frameFindings: [
          {
            frameIndex: 0,
            timestampSec: 0,
            sourcePath: req.inputPath,
            findings: [
              {
                ruleId: "github-token",
                category: "secret",
                start: 0,
                end: 40,
                line: 1,
                fingerprint: "0123456789abcdef",
                source: "ocr",
              },
            ],
          },
        ],
        totalFindings: 1,
      }),
    }),
    readStdin: async () => options.stdinText ?? "",
    stdout: (chunk) => {
      stdoutBuf.push(chunk);
    },
    stderr: (chunk) => {
      stderrBuf.push(chunk);
    },
  };
  return { rt, out: () => stdoutBuf.join(""), err: () => stderrBuf.join("") };
}

test("preflight degrades gracefully without gitleaks and only requires OCR tools with --with-ocr", async () => {
  const base = makeRuntime({ binaries: {} });
  assert.equal(await runCli(["preflight", "--json"], base.rt), 0);
  const parsed = JSON.parse(base.out()) as {
    readonly ok: boolean;
    readonly scanner: string;
    readonly advisories: ReadonlyArray<{ readonly code: string; readonly installHint: string }>;
  };
  assert.equal(parsed.ok, true);
  assert.equal(parsed.scanner, "vendored-catalog");
  assert.equal(parsed.advisories.length, 1);
  assert.equal(parsed.advisories[0]?.code, "preferred_unavailable");
  assert.ok(parsed.advisories[0]?.installHint.includes("gitleaks"));

  const withOcr = makeRuntime({ binaries: {} });
  assert.equal(await runCli(["preflight", "--with-ocr"], withOcr.rt), EXIT_MISSING_DEPENDENCY);
  assert.ok(withOcr.err().includes("ffmpeg"));
  assert.ok(withOcr.err().includes("tesseract"));
  assert.ok(withOcr.err().includes("Install:"));
});

test("redact supports stdin, --in/--out, --no-pii, and --json without leaking secrets", async () => {
  const token = ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
  const sample = `token=${token} mail=alice@example.org`;

  const noPii = makeRuntime({ stdinText: sample });
  assert.equal(await runCli(["redact", "--no-pii", "--json"], noPii.rt), 0);
  const report = JSON.parse(noPii.out()) as {
    readonly redactedText: string;
    readonly findings: readonly unknown[];
  };
  assert.equal(report.redactedText.includes(token), false);
  assert.equal(report.redactedText.includes("alice@example.org"), true);
  assert.equal(JSON.stringify(report.findings).includes(token), false);

  const workDir = await mkdtemp(join(tmpdir(), "text-redactor-cli-"));
  try {
    const inFile = join(workDir, "input.txt");
    const outFile = join(workDir, "output.txt");
    await writeFile(inFile, sample, "utf8");
    const fileRun = makeRuntime({});
    assert.equal(await runCli(["redact", "--in", inFile, "--out", outFile], fileRun.rt), 0);
    const written = await readFile(outFile, "utf8");
    assert.equal(written.includes(token), false);
    assert.equal(written.includes("alice@example.org"), false);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("scan exits 1 on --fail-on-findings, degrades cleanly without gitleaks, and ocr-scan fails fast exit 2", async () => {
  const token = ["AKIA", "0123456789ABCDEF"].join("");
  const dirty = makeRuntime({ binaries: {}, stdinText: `aws=${token}` });
  assert.equal(await runCli(["scan", "--fail-on-findings", "--json"], dirty.rt), 1);
  const scanPayload = JSON.parse(dirty.out()) as {
    readonly findingsCount: number;
    readonly advisories: ReadonlyArray<{ readonly code: string }>;
  };
  assert.ok(scanPayload.findingsCount >= 1);
  assert.equal(scanPayload.advisories[0]?.code, "preferred_unavailable");
  assert.equal(dirty.out().includes(token), false);

  const clean = makeRuntime({ binaries: {}, stdinText: "hello world" });
  assert.equal(await runCli(["scan", "--fail-on-findings"], clean.rt), 0);

  const missingOcr = makeRuntime({ binaries: {} });
  assert.equal(
    await runCli(["ocr-scan", "--in", "clip.mp4"], missingOcr.rt),
    EXIT_MISSING_DEPENDENCY,
  );
  assert.ok(missingOcr.err().includes("Install:"));

  const readyOcr = makeRuntime({
    binaries: { ffmpeg: "/usr/bin/ffmpeg", tesseract: "/usr/bin/tesseract" },
  });
  assert.equal(
    await runCli(["ocr-scan", "--in", "shot.png", "--fail-on-findings", "--json"], readyOcr.rt),
    1,
  );
  const ocrOut = JSON.parse(readyOcr.out()) as { readonly totalFindings: number };
  assert.equal(ocrOut.totalFindings, 1);
});

test("ocr-scan rejects invalid numeric flags with exit 2 and scan respects policy secret toggles", async () => {
  const ocrBins = { ffmpeg: "/usr/bin/ffmpeg", tesseract: "/usr/bin/tesseract" };
  for (const badArgs of [
    ["ocr-scan", "--in", "clip.mp4", "--fps", "0"],
    ["ocr-scan", "--in", "clip.mp4", "--fps", "-1"],
    ["ocr-scan", "--in", "clip.mp4", "--fps", "NaN"],
    ["ocr-scan", "--in", "clip.mp4", "--fps", "10abc"],
    ["ocr-scan", "--in", "clip.mp4", "--max-frames", "0"],
    ["ocr-scan", "--in", "clip.mp4", "--max-frames", "-1"],
    ["ocr-scan", "--in", "clip.mp4", "--max-frames", "10abc"],
    ["ocr-scan", "--in", "clip.mp4", "--max-frames", "1.5"],
  ]) {
    const run = makeRuntime({ binaries: ocrBins });
    assert.equal(
      await runCli(badArgs, run.rt),
      EXIT_MISSING_DEPENDENCY,
      `expected exit 2 for ${badArgs.join(" ")}`,
    );
  }

  let gitleaksCalled = 0;
  const basePolicy = defaultPolicy();
  const baseRun = makeRuntime({
    binaries: { gitleaks: "/usr/local/bin/gitleaks" },
    stdinText: "clean text",
  });
  const disabledSecretsRt: CliRuntime = {
    ...baseRun.rt,
    policy: { ...basePolicy, secrets: { ...basePolicy.secrets, enabled: false } },
    gitleaksPort: {
      id: "gitleaks",
      scanText: async () => {
        gitleaksCalled += 1;
        return [
          {
            ruleId: "custom-rule",
            category: "secret",
            start: 0,
            end: 5,
            line: 1,
            fingerprint: "0123456789abcdef",
            source: "gitleaks",
          },
        ];
      },
    },
  };
  assert.equal(await runCli(["scan", "--json"], disabledSecretsRt), 0);
  assert.equal(gitleaksCalled, 0);

  const filteredRun = makeRuntime({
    binaries: { gitleaks: "/usr/local/bin/gitleaks" },
    stdinText: "clean text",
  });
  const filteredRt: CliRuntime = {
    ...filteredRun.rt,
    policy: {
      ...basePolicy,
      secrets: { ...basePolicy.secrets, disabledRuleIds: ["suppressed-rule"] },
    },
    gitleaksPort: {
      id: "gitleaks",
      scanText: async () => [
        {
          ruleId: "suppressed-rule",
          category: "secret",
          start: 0,
          end: 5,
          line: 1,
          fingerprint: "0123456789abcdef",
          source: "gitleaks",
        },
      ],
    },
  };
  assert.equal(await runCli(["scan", "--fail-on-findings", "--json"], filteredRt), 0);
  const filteredJson = JSON.parse(filteredRun.out()) as { readonly findingsCount: number };
  assert.equal(filteredJson.findingsCount, 0);
});

test("E2E smoke: CLI --help, stdin pipe redact, and stripped-PATH preflight --json", async () => {
  const helpRun = await execSubprocess({
    command: process.execPath,
    args: [CLI_SCRIPT, "--help"],
    timeoutMs: 10_000,
  });
  assert.equal(helpRun.exitCode, 0);
  assert.ok(helpRun.stdout.includes("ocr-scan"));
  assert.equal(helpRun.stdout.includes("$"), false);

  const synthetic = ["ghp", "_", "B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9"].join("");
  const piped = await execSubprocess({
    command: process.execPath,
    args: [CLI_SCRIPT, "redact"],
    stdin: `secret=${synthetic}\n`,
    timeoutMs: 10_000,
  });
  assert.equal(piped.exitCode, 0);
  assert.equal(piped.stdout.includes(synthetic), false);
  assert.ok(piped.stdout.includes("[REDACTED:"));

  const stripped = await execSubprocess({
    command: process.execPath,
    args: [CLI_SCRIPT, "preflight", "--json"],
    env: { PATH: "" },
    timeoutMs: 10_000,
  });
  assert.equal(stripped.exitCode, 0);
  const preflightJson = JSON.parse(stripped.stdout) as {
    readonly ok: boolean;
    readonly scanner: string;
    readonly advisories: ReadonlyArray<{ readonly code: string }>;
  };
  assert.equal(preflightJson.ok, true);
  assert.equal(preflightJson.scanner, "vendored-catalog");
  assert.equal(preflightJson.advisories[0]?.code, "preferred_unavailable");
});
