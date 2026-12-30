import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

import {
  type ArtifactSelector,
  classifyArtifact,
  isValidRepo,
  type MatchedArtifact,
  safeOutputFileName,
  selectTargetArtifacts,
} from "../core/artifact-model.ts";
import {
  generateKeyPair,
  openRecord,
  type PrivateKeyBundle,
  RUN_ID_RE,
  TELEMETRY_ENTRY,
  TELEMETRY_PAYLOAD,
  TRANSCRIPT_ENTRY,
  TRANSCRIPT_PAYLOAD,
} from "../core/envelope.ts";
import type { DownloadStrategy } from "../core/ports.ts";
import {
  type CliRuntime,
  emitAdvisory,
  REPO_RUN_FLAGS,
  requireCapabilities,
  writeOutput,
} from "./cli-queries.ts";
import { EXIT_MISSING_DEPENDENCY } from "./preflight.ts";

interface WriteEntryInput {
  readonly record: Uint8Array;
  readonly payloadName: string;
  readonly artifact: MatchedArtifact;
  readonly recipient: PrivateKeyBundle;
  readonly outDir: string;
  readonly keepGzip: boolean;
  readonly suffix: string;
  readonly maxPlaintextBytes: number;
}

interface PulledArtifactOutput {
  readonly artifactId: number;
  readonly jobId: string;
  readonly transcriptPath: string;
  readonly telemetryPath?: string;
}

async function writeOpenedEntry(input: WriteEntryInput): Promise<string> {
  const opened = await openRecord({
    recipient: input.recipient,
    payloadName: input.payloadName,
    record: input.record,
    runId: input.artifact.runId,
    jobId: input.artifact.jobId,
  });
  const finalBytes = input.keepGzip
    ? opened
    : new Uint8Array(gunzipSync(opened, { maxOutputLength: input.maxPlaintextBytes }));
  const suffix = input.keepGzip ? `${input.suffix}.gz` : input.suffix;
  const fullPath = join(
    input.outDir,
    safeOutputFileName(input.artifact.runId, input.artifact.attempt, input.artifact.jobId, suffix),
  );
  await writeFile(fullPath, finalBytes, { mode: 0o600 });
  return fullPath;
}

function parsePullSelector(
  run: string | undefined,
  artifact: string | undefined,
): ArtifactSelector | string {
  if (Boolean(run) === Boolean(artifact)) {
    return "pull requires exactly one of --run <id> or --artifact <id>";
  }
  if (run !== undefined) {
    return RUN_ID_RE.test(run)
      ? { kind: "run", runId: run }
      : "pull --run must be a positive numeric run id";
  }
  const artifactRaw = artifact ?? "";
  if (!RUN_ID_RE.test(artifactRaw)) {
    return "pull --artifact must be a positive integer artifact id";
  }
  const artifactId = Number.parseInt(artifactRaw, 10);
  return Number.isSafeInteger(artifactId) && artifactId >= 1
    ? { kind: "artifact", artifactId }
    : "pull --artifact must be a positive integer artifact id";
}

async function pullSingleArtifact(
  rt: CliRuntime,
  options: {
    readonly repo: string;
    readonly artifact: MatchedArtifact;
    readonly strategy: DownloadStrategy;
    readonly recipient: PrivateKeyBundle;
    readonly outDir: string;
    readonly keepGzip: boolean;
  },
): Promise<PulledArtifactOutput> {
  const archive = await rt.artifactPort.downloadSingle({
    repo: options.repo,
    artifact: options.artifact,
    strategy: options.strategy,
    maxArchiveBytes: rt.policy.maxArchiveBytes,
  });
  const transcriptSealed = archive.entries.get(TRANSCRIPT_ENTRY);
  if (!transcriptSealed) {
    throw new Error(`artifact "${options.artifact.name}" does not contain ${TRANSCRIPT_ENTRY}`);
  }
  const transcriptPath = await writeOpenedEntry({
    record: transcriptSealed,
    payloadName: TRANSCRIPT_PAYLOAD,
    artifact: options.artifact,
    recipient: options.recipient,
    outDir: options.outDir,
    keepGzip: options.keepGzip,
    suffix: "transcript.json",
    maxPlaintextBytes: rt.policy.maxPlaintextBytes,
  });
  const telemetrySealed = archive.entries.get(TELEMETRY_ENTRY);
  const telemetryPath = telemetrySealed
    ? await writeOpenedEntry({
        record: telemetrySealed,
        payloadName: TELEMETRY_PAYLOAD,
        artifact: options.artifact,
        recipient: options.recipient,
        outDir: options.outDir,
        keepGzip: options.keepGzip,
        suffix: "otel.jsonl",
        maxPlaintextBytes: rt.policy.maxPlaintextBytes,
      })
    : undefined;
  return {
    artifactId: options.artifact.id,
    jobId: options.artifact.jobId,
    transcriptPath,
    ...(telemetryPath ? { telemetryPath } : {}),
  };
}

export async function handlePull(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      ...REPO_RUN_FLAGS,
      artifact: { type: "string" },
      "key-file": { type: "string" },
      out: { type: "string" },
      "keep-gzip": { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (!values.repo || !isValidRepo(values.repo)) {
    rt.stderr("pull requires --repo <owner/name>\n");
    return 2;
  }
  const selector = parsePullSelector(values.run, values.artifact);
  if (typeof selector === "string") {
    rt.stderr(`${selector}\n`);
    return 2;
  }
  const cap = await requireCapabilities(rt, values.json);
  if (!cap) {
    return EXIT_MISSING_DEPENDENCY;
  }
  const loaded = await rt.keyPort.loadPrivateKey({
    keyFile: values["key-file"],
    policy: rt.policy,
  });
  const raw = await rt.artifactPort.listArtifacts({
    repo: values.repo,
    runId: selector.kind === "run" ? selector.runId : undefined,
    artifactId: selector.kind === "artifact" ? selector.artifactId : undefined,
    limit: rt.policy.listLimit,
  });
  const targets = selectTargetArtifacts(
    raw.map((item) => classifyArtifact(item, rt.policy)),
    selector,
  );
  if (targets.length === 0) {
    rt.stderr("pull found no matching sealed transcript artifacts for the requested target\n");
    return 1;
  }
  const defaultOut = `lane-transcript-${selector.kind === "run" ? selector.runId : selector.artifactId}`;
  const outDir = resolve(values.out ?? defaultOut);
  await mkdir(outDir, { recursive: true, mode: 0o700 });
  const written: PulledArtifactOutput[] = [];
  for (const artifact of targets) {
    written.push(
      await pullSingleArtifact(rt, {
        repo: values.repo,
        artifact,
        strategy: cap.strategy,
        recipient: loaded.bundle,
        outDir,
        keepGzip: values["keep-gzip"],
      }),
    );
  }
  if (!values.json && cap.advisory) {
    emitAdvisory(rt, cap.advisory);
  }
  writeOutput(
    rt,
    values.json,
    {
      ok: true,
      repo: values.repo,
      strategy: cap.strategy,
      keyId: loaded.bundle.keyId,
      advisories: cap.advisory ? [cap.advisory] : [],
      files: written,
    },
    `pulled ${written.length} transcript(s) into ${outDir}\n`,
  );
  return 0;
}

export async function handleKeygen(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: { "out-dir": { type: "string" }, json: { type: "boolean", default: false } },
    strict: true,
    allowPositionals: false,
  });
  if (!values["out-dir"]) {
    rt.stderr("keygen requires --out-dir <dir>\n");
    return 2;
  }
  const outDir = resolve(values["out-dir"]);
  await mkdir(outDir, { recursive: true, mode: 0o700 });
  const generated = await generateKeyPair();
  const publicPath = join(outDir, "public.txt");
  const privatePath = join(outDir, "private.pem");
  await writeFile(privatePath, generated.privatePem, { mode: 0o600, flag: "wx" });
  try {
    await writeFile(publicPath, generated.publicLine, { mode: 0o644, flag: "wx" });
  } catch (error) {
    await rm(privatePath, { force: true });
    throw error;
  }
  writeOutput(
    rt,
    values.json,
    {
      ok: true,
      keyId: generated.keyId,
      publicPath,
      privatePath,
      publicLine: generated.publicLine.trim(),
    },
    `generated x25519 key ${generated.keyId}\npublic:  ${publicPath}\nprivate: ${privatePath}\n`,
  );
  return 0;
}
