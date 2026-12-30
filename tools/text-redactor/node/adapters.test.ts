import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { defaultPolicy } from "../core/policy.ts";
import type { ExecOutcome, ExecSpec, ProcessRunnerPort } from "../core/ports.ts";
import { createGitleaksAdapter } from "./gitleaks-adapter.ts";
import { classifyMediaPath, createOcrAdapter } from "./ocr-adapter.ts";

test("gitleaks-adapter invokes stdin with --redact and emits zero raw secret values", async () => {
  const token = ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
  const inputText = `header\ntoken=${token}\n`;
  const calls: ExecSpec[] = [];
  const runner: ProcessRunnerPort = {
    run: async (spec): Promise<ExecOutcome> => {
      calls.push(spec);
      return {
        exitCode: 3,
        stdout: JSON.stringify([
          {
            RuleID: "github-pat",
            StartLine: 2,
            EndLine: 2,
            StartColumn: 8,
            EndColumn: 47,
            Match: "REDACTED",
            Secret: token,
          },
        ]),
        stderr: "",
        timedOut: false,
        missingBinary: false,
      };
    },
  };

  const adapter = createGitleaksAdapter(runner);
  const findings = await adapter.scanText(inputText);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.command, "gitleaks");
  assert.ok(calls[0]?.args.includes("stdin"));
  assert.ok(calls[0]?.args.includes("--redact"));
  assert.equal(calls[0]?.stdin, inputText);

  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.ruleId, "github-pat");
  assert.equal(findings[0]?.line, 2);
  assert.equal(findings[0]?.source, "gitleaks");
  assert.equal(JSON.stringify(findings).includes(token), false);
});

test("gitleaks-adapter maps UTF-8 byte columns with multi-byte characters and emoji to exact UTF-16 offsets", async () => {
  const token = ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
  const cases = [
    { input: `café 🚀 token=${token}\n`, startLine: 1, startCol: 18, endCol: 57 },
    { input: `line1\ncafé 🚀 token=${token}\n`, startLine: 2, startCol: 19, endCol: 58 },
  ];
  for (const item of cases) {
    const runner: ProcessRunnerPort = {
      run: async (): Promise<ExecOutcome> => ({
        exitCode: 3,
        stdout: JSON.stringify([
          {
            RuleID: "github-pat",
            StartLine: item.startLine,
            EndLine: item.startLine,
            StartColumn: item.startCol,
            EndColumn: item.endCol,
            Match: "REDACTED",
            Secret: "REDACTED",
          },
        ]),
        stderr: "",
        timedOut: false,
        missingBinary: false,
      }),
    };
    const [finding] = await createGitleaksAdapter(runner).scanText(item.input);
    assert.ok(finding);
    assert.equal(item.input.slice(finding.start, finding.end), token);
  }
});

test("ocr-adapter isolates staging directory for video frames and pipes OCR text through SSOT redactor", async () => {
  const baseDir = await mkdtemp(join(tmpdir(), "text-redactor-ocr-test-"));
  const unrelatedFile = join(baseDir, "unrelated.png");
  await writeFile(unrelatedFile, "not-a-frame", "utf8");
  const syntheticToken = ["ghp", "_", "Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2"].join("");
  const seenCommands: ExecSpec[] = [];
  let createdStagingDir = "";

  const runner: ProcessRunnerPort = {
    run: async (spec): Promise<ExecOutcome> => {
      seenCommands.push(spec);
      if (spec.command === "ffmpeg") {
        const patternArg = spec.args.at(-1) ?? "";
        createdStagingDir = dirname(patternArg);
        await writeFile(join(createdStagingDir, "frame-0001.png"), "png-bytes", "utf8");
        await writeFile(join(createdStagingDir, "frame-0002.png"), "png-bytes", "utf8");
        return { exitCode: 0, stdout: "", stderr: "", timedOut: false, missingBinary: false };
      }
      if (spec.command === "tesseract") {
        const imgPath = spec.args[0] ?? "";
        const text = imgPath.endsWith("frame-0002.png")
          ? `leaked=${syntheticToken}\n`
          : "benign slide text\n";
        return { exitCode: 0, stdout: text, stderr: "", timedOut: false, missingBinary: false };
      }
      return {
        exitCode: 1,
        stdout: "",
        stderr: "unexpected",
        timedOut: false,
        missingBinary: false,
      };
    },
  };

  try {
    const ocr = createOcrAdapter(runner, { policy: defaultPolicy(), stagingBaseDir: baseDir });
    const report = await ocr.scanMedia({
      inputPath: "/tmp/demo.mp4",
      fps: 2,
      maxFrames: 10,
      language: "eng",
    });

    assert.equal(report.mediaKind, "video");
    assert.equal(report.framesScanned, 2);
    assert.equal(report.totalFindings, 1);
    assert.equal(report.frameFindings.length, 1);
    assert.equal(report.frameFindings[0]?.frameIndex, 1);
    assert.equal(report.frameFindings[0]?.timestampSec, 0.5);
    assert.equal(JSON.stringify(report).includes(syntheticToken), false);

    const tesseractInputs = seenCommands
      .filter((c) => c.command === "tesseract")
      .map((c) => c.args[0]);
    assert.equal(tesseractInputs.length, 2);
    assert.equal(tesseractInputs.includes(unrelatedFile), false);

    const remaining = await readdir(baseDir);
    assert.deepEqual(remaining, ["unrelated.png"]);
    assert.ok(createdStagingDir.startsWith(baseDir));
  } finally {
    await rm(baseDir, { recursive: true, force: true });
  }
});

test("ocr-adapter scans single image directly without invoking ffmpeg and rejects unknown extensions", async () => {
  const token = ["AKIA", "0123456789ABCDEF"].join("");
  const commands: string[] = [];
  const runner: ProcessRunnerPort = {
    run: async (spec): Promise<ExecOutcome> => {
      commands.push(spec.command);
      return {
        exitCode: 0,
        stdout: `key=${token}`,
        stderr: "",
        timedOut: false,
        missingBinary: false,
      };
    },
  };

  const ocr = createOcrAdapter(runner, { policy: defaultPolicy() });
  const report = await ocr.scanMedia({
    inputPath: "screenshot.png",
    fps: 1,
    maxFrames: 5,
    language: "eng",
  });
  assert.deepEqual(commands, ["tesseract"]);
  assert.equal(report.mediaKind, "image");
  assert.equal(report.totalFindings, 1);
  assert.equal(JSON.stringify(report).includes(token), false);
  assert.throws(() => classifyMediaPath("archive.tar.gz"), /Unsupported media extension/);
});
