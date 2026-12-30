import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { text as readStreamText } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { defaultPolicy, parsePolicy, type RedactorPolicy } from "../core/policy.ts";
import type {
  BinaryProbePort,
  CapabilityAdvisory,
  ExternalScannerPort,
  OcrFramePort,
  ProcessRunnerPort,
  RedactionFinding,
} from "../core/ports.ts";
import { redactText, scanText } from "../core/span-redactor.ts";
import { createGitleaksAdapter } from "../node/gitleaks-adapter.ts";
import { createOcrAdapter } from "../node/ocr-adapter.ts";
import {
  createBinaryProbe,
  type DependencyFailure,
  EXIT_MISSING_DEPENDENCY,
  formatMissingDependency,
  probeOcrDependencies,
  probeScannerCapability,
} from "../node/preflight.ts";
import { createSubprocessRunner } from "../node/process-exec.ts";

export interface CliRuntime {
  readonly policy: RedactorPolicy;
  readonly probePort: BinaryProbePort;
  readonly gitleaksPort: ExternalScannerPort;
  readonly makeOcrPort: (policy: RedactorPolicy) => OcrFramePort;
  readonly readStdin: () => Promise<string>;
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
}

const USAGE = `text-redactor — redact secrets and PII from text, files, and optional OCR frames

Subcommands:
  preflight [--with-ocr] [--json]
  redact [--in <file>] [--out <file>] [--policy <file>] [--no-pii] [--json]
  scan [--in <file>] [--policy <file>] [--fail-on-findings] [--json]
  ocr-scan --in <image-or-video> [--fps <n>] [--max-frames <n>] [--policy <file>]
           [--fail-on-findings] [--json]

Exit codes: 0 success, 1 findings with --fail-on-findings or error, 2 missing dependency or invalid request
`;

export function createDefaultCliRuntime(
  runner: ProcessRunnerPort = createSubprocessRunner(),
): CliRuntime {
  return {
    policy: defaultPolicy(),
    probePort: createBinaryProbe(runner),
    gitleaksPort: createGitleaksAdapter(runner),
    makeOcrPort: (policy) => createOcrAdapter(runner, { policy }),
    readStdin: () => readStreamText(process.stdin),
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  };
}

const emitJson = (rt: CliRuntime, payload: unknown): void =>
  rt.stdout(`${JSON.stringify(payload, null, 2)}\n`);

function emitMissing(
  failures: readonly DependencyFailure[],
  asJson: boolean,
  rt: CliRuntime,
): number {
  if (asJson) {
    emitJson(rt, { ok: false, exitCode: EXIT_MISSING_DEPENDENCY, missing: failures });
  } else {
    rt.stderr(`${failures.map(formatMissingDependency).join("\n")}\n`);
  }
  return EXIT_MISSING_DEPENDENCY;
}

const resolvePolicy = async (
  file: string | undefined,
  base: RedactorPolicy,
): Promise<RedactorPolicy> => (file ? parsePolicy(JSON.parse(await readFile(file, "utf8"))) : base);

const readInput = (file: string | undefined, rt: CliRuntime): Promise<string> =>
  file ? readFile(file, "utf8") : rt.readStdin();

function mergeExternal(
  local: readonly RedactionFinding[],
  ext: readonly RedactionFinding[],
): readonly RedactionFinding[] {
  const out = [...local];
  for (const item of ext) {
    const dup = out.some(
      (e) =>
        e.line === item.line &&
        (e.ruleId === item.ruleId || (item.start < e.end && item.end > e.start)),
    );
    if (!dup) {
      out.push(item);
    }
  }
  return out.sort((a, b) => a.start - b.start || a.line - b.line);
}

function parseFlags<O extends NonNullable<Parameters<typeof parseArgs>[0]>["options"]>(
  args: readonly string[],
  options: O,
) {
  return parseArgs({ args: [...args], options, strict: true, allowPositionals: false }).values;
}

async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = parseFlags(args, {
    "with-ocr": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  });
  const scanner = await probeScannerCapability(rt.probePort);
  const ocr = flags["with-ocr"] ? await probeOcrDependencies(rt.probePort) : undefined;
  const ok = ocr === undefined ? true : ocr.ok;
  const advisories: readonly CapabilityAdvisory[] = scanner.advisory ? [scanner.advisory] : [];
  if (flags.json) {
    emitJson(rt, { ok, scanner: scanner.mode, scannerCheck: scanner.check, advisories, ocr });
  } else if (ok) {
    rt.stdout(`preflight: ok (scanner=${scanner.mode}${ocr ? ", ocr=ready" : ""})\n`);
    for (const a of advisories) {
      rt.stderr(
        `advisory [${a.code}]: ${a.preferred} unavailable; using ${a.fallback}. Install: ${a.installHint}\n`,
      );
    }
  } else if (ocr) {
    return emitMissing(ocr.failures, false, rt);
  }
  return ok ? 0 : EXIT_MISSING_DEPENDENCY;
}

async function handleRedact(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = parseFlags(args, {
    in: { type: "string" },
    out: { type: "string" },
    policy: { type: "string" },
    "no-pii": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  });
  const loaded = await resolvePolicy(flags.policy as string | undefined, rt.policy);
  const policy: RedactorPolicy = flags["no-pii"]
    ? { ...loaded, pii: { ...loaded.pii, enabled: false } }
    : loaded;
  const report = redactText(await readInput(flags.in as string | undefined, rt), { policy });
  const rendered = flags.json ? `${JSON.stringify(report, null, 2)}\n` : report.redactedText;
  if (typeof flags.out === "string") {
    await writeFile(flags.out, rendered, "utf8");
  } else {
    rt.stdout(rendered);
  }
  return 0;
}

async function handleScan(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = parseFlags(args, {
    "fail-on-findings": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    policy: { type: "string" },
    in: { type: "string" },
  });
  const policy = await resolvePolicy(flags.policy as string | undefined, rt.policy);
  const text = await readInput(flags.in as string | undefined, rt);
  const probe = await probeScannerCapability(rt.probePort);
  const advisories: CapabilityAdvisory[] = probe.advisory ? [probe.advisory] : [];
  let findings = scanText(text, { policy });
  if (probe.mode === "gitleaks") {
    findings = mergeExternal(findings, await rt.gitleaksPort.scanText(text));
  }
  if (flags.json) {
    emitJson(rt, { scanner: probe.mode, findingsCount: findings.length, findings, advisories });
  } else {
    rt.stdout(`scan: ${findings.length} finding(s) (scanner=${probe.mode})\n`);
    for (const item of findings) {
      rt.stdout(`  line ${item.line} [${item.category}] ${item.ruleId} (${item.fingerprint})\n`);
    }
    for (const adv of advisories) {
      rt.stderr(
        `advisory [${adv.code}]: ${adv.preferred} unavailable; using ${adv.fallback}. Install: ${adv.installHint}\n`,
      );
    }
  }
  return flags["fail-on-findings"] && findings.length > 0 ? 1 : 0;
}

async function handleOcrScan(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = parseFlags(args, {
    "fail-on-findings": { type: "boolean", default: false },
    "max-frames": { type: "string" },
    json: { type: "boolean", default: false },
    policy: { type: "string" },
    fps: { type: "string" },
    in: { type: "string" },
  });
  if (typeof flags.in !== "string" || flags.in.length === 0) {
    rt.stderr("ocr-scan requires --in <image-or-video>\n");
    return EXIT_MISSING_DEPENDENCY;
  }
  const ocrProbe = await probeOcrDependencies(rt.probePort);
  if (!ocrProbe.ok) {
    return emitMissing(ocrProbe.failures, Boolean(flags.json), rt);
  }
  const policy = await resolvePolicy(flags.policy as string | undefined, rt.policy);
  const fps = typeof flags.fps === "string" ? Number.parseFloat(flags.fps) : policy.ocr.fps;
  const maxFrames =
    typeof flags["max-frames"] === "string"
      ? Number.parseInt(flags["max-frames"], 10)
      : policy.ocr.maxFrames;
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isInteger(maxFrames) || maxFrames < 1) {
    rt.stderr("ocr-scan requires positive --fps and integer --max-frames >= 1\n");
    return EXIT_MISSING_DEPENDENCY;
  }
  const report = await rt.makeOcrPort(policy).scanMedia({
    inputPath: flags.in,
    fps,
    maxFrames,
    language: policy.ocr.language,
  });
  if (flags.json) {
    emitJson(rt, report);
  } else {
    rt.stdout(
      `ocr-scan: ${report.totalFindings} finding(s) across ${report.framesScanned} frame(s)\n`,
    );
  }
  return flags["fail-on-findings"] && report.totalFindings > 0 ? 1 : 0;
}

async function dispatchSubcommand(
  subcommand: string,
  rest: readonly string[],
  rt: CliRuntime,
): Promise<number> {
  switch (subcommand) {
    case "":
    case "--help":
    case "-h":
    case "help":
      rt.stdout(USAGE);
      return 0;
    case "preflight":
      return handlePreflight(rest, rt);
    case "redact":
      return handleRedact(rest, rt);
    case "scan":
      return handleScan(rest, rt);
    case "ocr-scan":
      return handleOcrScan(rest, rt);
    default:
      rt.stderr(`Unknown subcommand "${subcommand}". Run with --help for usage.\n`);
      return EXIT_MISSING_DEPENDENCY;
  }
}

export async function runCli(
  argv: readonly string[],
  rt: CliRuntime = createDefaultCliRuntime(),
): Promise<number> {
  const [subcommand = "", ...rest] = argv;
  return dispatchSubcommand(subcommand, rest, rt).catch((error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    rt.stderr(`text-redactor: ${detail}\n`);
    return 1;
  });
}

const entryArg = process.argv[1];
if (entryArg !== undefined && fileURLToPath(import.meta.url) === resolve(entryArg)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
