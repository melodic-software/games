import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { cleanCaptions } from "../core/caption-cleaner.ts";
import { type AsrEngineId, type IngestPolicy, parsePolicy } from "../core/policy.ts";
import type {
  AsrEnginePort,
  BinaryProbePort,
  FrameComposePort,
  MediaAcquirePort,
  ThrottleLockPort,
} from "../core/ports.ts";
import { selectAsrEngine } from "./asr-adapters.ts";
import {
  checkDependency,
  type DependencyCheck,
  type DependencyFailure,
  EXIT_MISSING_DEPENDENCY,
  formatDependencyFailure,
  IMAGEMAGICK_DEP,
  REQUIRED_MEDIA_DEPS,
} from "./preflight.ts";

export interface CliRuntime {
  readonly policy: IngestPolicy;
  readonly probePort: BinaryProbePort;
  readonly mediaPort: MediaAcquirePort;
  readonly framePort: FrameComposePort;
  readonly throttlePort: ThrottleLockPort;
  readonly asrAdapters: ReadonlyMap<AsrEngineId, AsrEnginePort>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export const emit = (rt: CliRuntime, asJson: boolean, payload: unknown, text: string): void =>
  rt.stdout(asJson ? `${JSON.stringify(payload, null, 2)}\n` : text);

export function reportMissing(
  failures: readonly DependencyFailure[],
  asJson: boolean,
  rt: CliRuntime,
): number {
  if (asJson) {
    emit(rt, true, { ok: false, exitCode: EXIT_MISSING_DEPENDENCY, missing: failures }, "");
  } else {
    rt.stderr(`${failures.map(formatDependencyFailure).join("\n")}\n`);
  }
  return EXIT_MISSING_DEPENDENCY;
}

export async function requireDeps(
  ids: readonly string[],
  asJson: boolean,
  rt: CliRuntime,
): Promise<boolean> {
  const checks = await Promise.all(
    REQUIRED_MEDIA_DEPS.filter((s) => ids.includes(s.id)).map((s) =>
      checkDependency(s, rt.probePort),
    ),
  );
  const failures = checks.filter((c): c is DependencyFailure => !c.ok);
  if (failures.length > 0) {
    reportMissing(failures, asJson, rt);
    return false;
  }
  return true;
}

export async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      json: { type: "boolean", default: false },
      "with-contact-sheet": { type: "boolean", default: false },
      policy: { type: "string" },
    },
    strict: true,
    allowPositionals: false,
  });
  const policy = values.policy
    ? parsePolicy(JSON.parse(await readFile(values.policy, "utf8")))
    : rt.policy;
  const required = await Promise.all(
    REQUIRED_MEDIA_DEPS.map((s) => checkDependency(s, rt.probePort)),
  );
  const optional: DependencyCheck[] = values["with-contact-sheet"]
    ? [await checkDependency(IMAGEMAGICK_DEP, rt.probePort)]
    : [];
  const asr = await selectAsrEngine(policy.asr.preferenceOrder, rt.asrAdapters, rt.probePort);
  const failures = [...required, ...optional].filter((c): c is DependencyFailure => !c.ok);
  const ok = failures.length === 0;
  const report = {
    ok,
    required,
    optional,
    asr: asr.ok
      ? {
          available: true,
          chosen: asr.chosen.id,
          label: asr.chosen.label,
          advisories: asr.advisory ? [asr.advisory] : [],
          checks: asr.checks,
        }
      : { available: false, advisories: [], checks: asr.checks, message: asr.message },
  };
  if (values.json) {
    emit(rt, true, report, "");
  } else if (ok) {
    rt.stdout(`preflight: ok (asr=${asr.ok ? asr.chosen.label : "none"})\n`);
    if (asr.ok && asr.advisory) {
      const a = asr.advisory;
      rt.stderr(
        `advisory [${a.code}]: ${a.preferred} unavailable (${a.reason}); using ${a.fallback} (${a.tradeOff}). Install: ${a.installHint}\n`,
      );
    }
  } else {
    reportMissing(failures, false, rt);
  }
  return ok ? 0 : EXIT_MISSING_DEPENDENCY;
}

export async function handleInspect(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { json: { type: "boolean", default: false } },
    strict: true,
    allowPositionals: true,
  });
  const target = positionals[0];
  if (!target) {
    rt.stderr("inspect requires a URL or local media file path\n");
    return 2;
  }
  if (target.startsWith("http://") || target.startsWith("https://")) {
    if (!(await requireDeps(["yt-dlp"], values.json, rt))) {
      return EXIT_MISSING_DEPENDENCY;
    }
    const metadata = await rt.mediaPort.probeMetadata(target);
    emit(
      rt,
      values.json,
      { kind: "remote", target, metadata },
      `${metadata.title} (${metadata.channel}, ${metadata.durationSec}s)\n`,
    );
    return 0;
  }
  if (!(await requireDeps(["ffprobe"], values.json, rt))) {
    return EXIT_MISSING_DEPENDENCY;
  }
  const durationSec = await rt.framePort.probeDuration(target);
  emit(
    rt,
    values.json,
    { kind: "local", target, durationSec },
    `${target}: ${durationSec.toFixed(2)}s\n`,
  );
  return 0;
}

export async function handleCleanCaptions(
  args: readonly string[],
  rt: CliRuntime,
): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { format: { type: "string", default: "vtt" } },
    strict: true,
    allowPositionals: true,
  });
  const filePath = positionals[0];
  if (!filePath) {
    rt.stderr("clean-captions requires a caption file path\n");
    return 2;
  }
  const cleaned = cleanCaptions(await readFile(filePath, "utf8"));
  if (values.format === "json") {
    emit(rt, true, cleaned, "");
  } else if (values.format === "text") {
    rt.stdout(`${cleaned.transcript}\n`);
  } else if (values.format === "vtt") {
    rt.stdout(cleaned.vtt);
  } else {
    rt.stderr(`Unsupported --format "${values.format}" (expected vtt, text, or json)\n`);
    return 2;
  }
  return 0;
}
