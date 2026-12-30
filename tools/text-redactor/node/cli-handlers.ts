import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { parsePolicy, type RedactorPolicy } from "../core/policy.ts";
import type {
  BinaryProbePort,
  CapabilityAdvisory,
  ExternalScannerPort,
  OcrFramePort,
  RedactionFinding,
} from "../core/ports.ts";
import { redactText, scanText } from "../core/span-redactor.ts";
import {
  type DependencyFailure,
  EXIT_MISSING_DEPENDENCY,
  formatMissingDependency,
  probeOcrDependencies,
  probeScannerCapability,
} from "./preflight.ts";

export interface CliRuntime {
  readonly policy: RedactorPolicy;
  readonly probePort: BinaryProbePort;
  readonly gitleaksPort: ExternalScannerPort;
  readonly makeOcrPort: (policy: RedactorPolicy) => OcrFramePort;
  readonly readStdin: () => Promise<string>;
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
}

const POSITIVE_FLOAT_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const POSITIVE_INT_RE = /^\d+$/;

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

function parseStrictPositiveFloat(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!POSITIVE_FLOAT_RE.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function parseStrictPositiveInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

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

export async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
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

export async function handleRedact(args: readonly string[], rt: CliRuntime): Promise<number> {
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

export async function handleScan(args: readonly string[], rt: CliRuntime): Promise<number> {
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
  if (policy.secrets.enabled && probe.mode === "gitleaks") {
    const disabled = new Set(policy.secrets.disabledRuleIds);
    const external = (await rt.gitleaksPort.scanText(text)).filter((f) => !disabled.has(f.ruleId));
    findings = mergeExternal(findings, external);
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

export async function handleOcrScan(args: readonly string[], rt: CliRuntime): Promise<number> {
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
  const policy = await resolvePolicy(flags.policy as string | undefined, rt.policy);
  const fps = typeof flags.fps === "string" ? parseStrictPositiveFloat(flags.fps) : policy.ocr.fps;
  const maxFrames =
    typeof flags["max-frames"] === "string"
      ? parseStrictPositiveInt(flags["max-frames"])
      : policy.ocr.maxFrames;
  if (fps === undefined || maxFrames === undefined) {
    rt.stderr("ocr-scan requires positive --fps and integer --max-frames >= 1\n");
    return EXIT_MISSING_DEPENDENCY;
  }
  const ocrProbe = await probeOcrDependencies(rt.probePort);
  if (!ocrProbe.ok) {
    return emitMissing(ocrProbe.failures, Boolean(flags.json), rt);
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
