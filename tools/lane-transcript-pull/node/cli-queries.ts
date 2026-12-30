import { readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

import {
  type CapabilityAdvisory,
  classifyArtifact,
  isValidRepo,
  type MatchedArtifact,
} from "../core/artifact-model.ts";
import { JOB_ID_RE, openRecord, RUN_ID_RE, TRANSCRIPT_PAYLOAD } from "../core/envelope.ts";
import { type PullPolicy, parsePolicy } from "../core/policy.ts";
import type { ArtifactSourcePort, CommandProbePort, KeyStorePort } from "../core/ports.ts";
import {
  EXIT_MISSING_DEPENDENCY,
  type PullCapabilityReport,
  probePullCapabilities,
} from "./preflight.ts";

export interface CliRuntime {
  readonly policy: PullPolicy;
  readonly probePort: CommandProbePort;
  readonly artifactPort: ArtifactSourcePort;
  readonly keyPort: KeyStorePort;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

const FILENAME_HINT_RE =
  /^([1-9][0-9]{0,19})-[1-9][0-9]{0,4}-([A-Za-z_][A-Za-z0-9_-]{0,99})\.([a-z0-9][a-z0-9._-]*)\.sealed$/;

export function writeOutput(rt: CliRuntime, asJson: boolean, payload: unknown, text: string): void {
  rt.stdout(asJson ? `${JSON.stringify(payload, null, 2)}\n` : text);
}

export function emitAdvisory(rt: CliRuntime, adv: CapabilityAdvisory): void {
  rt.stderr(
    `advisory [${adv.code}]: ${adv.preferred} unavailable (${adv.reason}); using ${adv.fallback} (${adv.tradeOff}). Install: ${adv.installHint}\n`,
  );
}

export async function requireCapabilities(
  rt: CliRuntime,
  asJson: boolean,
  extra?: Readonly<Record<string, unknown>>,
): Promise<Extract<PullCapabilityReport, { readonly ok: true }> | undefined> {
  const cap = await probePullCapabilities(rt.probePort);
  if (cap.ok) {
    return cap;
  }
  if (asJson) {
    writeOutput(rt, true, { ...cap, ...extra }, "");
  } else {
    rt.stderr(`${cap.message}\n`);
  }
  return undefined;
}

export async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
  const parsed = parseArgs({
    args: [...args],
    options: { policy: { type: "string" }, json: { type: "boolean", default: false } },
    strict: true,
    allowPositionals: false,
  });
  const activePolicy = parsed.values.policy
    ? parsePolicy(JSON.parse(await readFile(resolve(parsed.values.policy), "utf8")))
    : rt.policy;
  const cap = await requireCapabilities(rt, parsed.values.json, { policy: activePolicy });
  if (!cap) {
    return EXIT_MISSING_DEPENDENCY;
  }
  const advisories = cap.advisory ? [cap.advisory] : [];
  if (parsed.values.json) {
    writeOutput(
      rt,
      true,
      { ok: true, strategy: cap.strategy, advisories, checks: cap.checks, policy: activePolicy },
      "",
    );
  } else {
    rt.stdout(`preflight: ok (strategy=${cap.strategy})\n`);
    if (cap.advisory) {
      emitAdvisory(rt, cap.advisory);
    }
  }
  return 0;
}

export const REPO_RUN_FLAGS = {
  repo: { type: "string" },
  run: { type: "string" },
  json: { type: "boolean", default: false },
} as const;

const POSITIVE_INT_RE = /^[1-9][0-9]*$/;

function parseListLimit(raw: string | undefined, fallback: number): number | undefined {
  if (raw === undefined) {
    return fallback;
  }
  if (!POSITIVE_INT_RE.test(raw)) {
    return undefined;
  }
  const parsed = Number.parseInt(raw, 10);
  return parsed >= 1 && parsed <= 100 ? parsed : undefined;
}

export async function handleList(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: { ...REPO_RUN_FLAGS, limit: { type: "string" } },
    strict: true,
    allowPositionals: false,
  });
  if (!values.repo || !isValidRepo(values.repo)) {
    rt.stderr("list requires --repo <owner/name>\n");
    return 2;
  }
  if (values.run !== undefined && !RUN_ID_RE.test(values.run)) {
    rt.stderr("list --run must be a positive numeric run id\n");
    return 2;
  }
  const limit = parseListLimit(values.limit, rt.policy.listLimit);
  if (limit === undefined) {
    rt.stderr("list --limit must be an integer in [1, 100]\n");
    return 2;
  }
  if (!(await requireCapabilities(rt, values.json))) {
    return EXIT_MISSING_DEPENDENCY;
  }
  const raw = await rt.artifactPort.listArtifacts({ repo: values.repo, runId: values.run, limit });
  const matched = raw
    .map((item) => classifyArtifact(item, rt.policy))
    .filter((item): item is MatchedArtifact => item.kind === "matched");
  const lines = matched
    .map(
      (a) =>
        `${a.id}\t${a.runId}\t${a.jobId}\tattempt=${a.attempt}\t${a.sizeBytes}B\t${a.createdAt}`,
    )
    .join("\n");
  writeOutput(
    rt,
    values.json,
    { repo: values.repo, count: matched.length, artifacts: matched },
    matched.length > 0 ? `${lines}\n` : "no matching sealed transcript artifacts found\n",
  );
  return 0;
}

export async function handleDecrypt(args: readonly string[], rt: CliRuntime): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      in: { type: "string" },
      out: { type: "string" },
      run: { type: "string" },
      job: { type: "string" },
      payload: { type: "string" },
      "key-file": { type: "string" },
      gunzip: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (!values.in) {
    rt.stderr("decrypt requires --in <file>\n");
    return 2;
  }
  const hint = FILENAME_HINT_RE.exec(basename(values.in));
  const runId = values.run ?? hint?.[1];
  const jobId = values.job ?? hint?.[2];
  const payloadName = values.payload ?? hint?.[3] ?? TRANSCRIPT_PAYLOAD;
  if (!runId || !RUN_ID_RE.test(runId) || !jobId || !JOB_ID_RE.test(jobId)) {
    rt.stderr("decrypt requires valid --run <id> and --job <id> for AAD verification\n");
    return 2;
  }
  const loaded = await rt.keyPort.loadPrivateKey({
    keyFile: values["key-file"],
    policy: rt.policy,
  });
  const sealed = await readFile(resolve(values.in));
  const opened = await openRecord({
    recipient: loaded.bundle,
    payloadName,
    record: new Uint8Array(sealed.buffer, sealed.byteOffset, sealed.byteLength),
    runId,
    jobId,
  });
  const plain = values.gunzip
    ? new Uint8Array(gunzipSync(opened, { maxOutputLength: rt.policy.maxPlaintextBytes }))
    : opened;
  if (values.out) {
    const outPath = resolve(values.out);
    await writeFile(outPath, plain, { mode: 0o600 });
    writeOutput(
      rt,
      values.json,
      {
        ok: true,
        keyId: loaded.bundle.keyId,
        runId,
        jobId,
        payloadName,
        bytes: plain.byteLength,
        outPath,
      },
      `decrypted ${plain.byteLength} bytes to ${outPath}\n`,
    );
    return 0;
  }
  const text = new TextDecoder().decode(plain);
  writeOutput(
    rt,
    values.json,
    {
      ok: true,
      keyId: loaded.bundle.keyId,
      runId,
      jobId,
      payloadName,
      bytes: plain.byteLength,
      text,
    },
    text,
  );
  return 0;
}
