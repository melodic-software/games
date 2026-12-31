import { resolve } from "node:path";
import { type ParseArgsConfig, parseArgs } from "node:util";

import type {
  CapabilityProbePort,
  HarnessCapabilityCheck,
  HarnessCatalogPort,
  HarnessDescriptor,
  ProcessExecPort,
  TrustedPolicy,
} from "../core/ports.ts";
import type { RepoConfigLoadResult } from "./config-loader.ts";
import {
  assertExistingDirectory,
  EXIT_PRECONDITION,
  formatCapabilityAdvisory,
  formatMissingHarness,
  resolveWorkspaceTrustRoot,
} from "./preflight.ts";

export interface CliRuntime {
  readonly catalog: HarnessCatalogPort;
  readonly exec: ProcessExecPort;
  readonly probe: CapabilityProbePort;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly loadTrusted: (
    explicitPath?: string,
    workspaceTrustRoot?: string,
  ) => Promise<TrustedPolicy>;
  readonly loadRepo: (cwd: string) => Promise<RepoConfigLoadResult>;
  readonly readPromptFile: (filePath: string) => Promise<string>;
  readonly readStdin: () => Promise<string | undefined>;
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
}

export const writeJson = (rt: CliRuntime, payload: unknown): void => {
  rt.stdout(`${JSON.stringify(payload, null, 2)}\n`);
};

export const rejectUsage = (rt: CliRuntime, message: string): number => {
  rt.stderr(`headless-agent: ${message}\n`);
  return EXIT_PRECONDITION;
};

export function readCliOptions<O extends NonNullable<ParseArgsConfig["options"]>>(
  rawArgs: readonly string[],
  schema: O,
) {
  const parsed = parseArgs({
    allowPositionals: false,
    args: [...rawArgs],
    options: schema,
    strict: true,
  });
  return parsed.values;
}

export async function handleHarnesses(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = readCliOptions(args, {
    json: { type: "boolean", default: false },
  });
  const list = rt.catalog.list();
  if (flags.json) {
    writeJson(rt, { harnesses: list });
    return 0;
  }
  for (const item of list) {
    rt.stdout(
      `${item.id.padEnd(12)} binary=${item.binary.padEnd(8)} stream=${item.streamFormat}  ${item.displayName}\n`,
    );
  }
  return 0;
}

function selectPreflightTargets(
  harnessId: string | undefined,
  rt: CliRuntime,
): readonly HarnessDescriptor[] | undefined {
  if (harnessId === undefined) {
    return rt.catalog.list();
  }
  const found = rt.catalog.get(harnessId);
  if (found === undefined) {
    rejectUsage(rt, `unknown harness "${harnessId}"`);
    return undefined;
  }
  return [found];
}

function emitPreflightOutput(
  rt: CliRuntime,
  results: readonly HarnessCapabilityCheck[],
  options: {
    readonly asJson: boolean;
    readonly singleTarget: boolean;
    readonly allOk: boolean;
  },
): void {
  for (const item of results) {
    if (!item.ok) {
      if (options.singleTarget || !options.allOk) {
        rt.stderr(`${formatMissingHarness(item)}\n`);
      }
      continue;
    }
    if (!options.asJson) {
      rt.stdout(
        `preflight: ${item.harnessId} ok (binary=${item.resolvedPath}, stream=${item.streamFormat})\n`,
      );
    }
    for (const advisory of item.advisories) {
      rt.stderr(`${formatCapabilityAdvisory(advisory)}\n`);
    }
  }
}

export async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = readCliOptions(args, {
    harness: { type: "string" },
    cwd: { type: "string" },
    binary: { type: "string" },
    config: { type: "string" },
    json: { type: "boolean", default: false },
  });
  if (flags.binary !== undefined && flags.harness === undefined) {
    return rejectUsage(rt, "preflight --binary requires --harness");
  }
  const workspaceDir = flags.cwd === undefined ? rt.cwd : resolve(rt.cwd, flags.cwd);
  assertExistingDirectory(workspaceDir);
  const trustRoot = resolveWorkspaceTrustRoot(workspaceDir);
  const trusted = await rt.loadTrusted(flags.config, trustRoot);
  const targets = selectPreflightTargets(flags.harness, rt);
  if (targets === undefined) {
    return EXIT_PRECONDITION;
  }
  const results: HarnessCapabilityCheck[] = [];
  for (const descriptor of targets) {
    const fromCli = flags.harness !== undefined && flags.binary !== undefined;
    const trustedPath = Object.hasOwn(trusted.binaryOverrides, descriptor.id)
      ? trusted.binaryOverrides[descriptor.id]
      : undefined;
    const override = fromCli ? flags.binary : trustedPath;
    const check = await rt.probe.probeHarness(descriptor, {
      env: rt.env,
      workspaceDir: trustRoot,
      ...(override === undefined ? {} : { binaryOverride: override, binaryFromCli: fromCli }),
    });
    results.push(check);
  }
  const allOk =
    flags.harness === undefined
      ? results.some((item) => item.ok)
      : results.every((item) => item.ok);
  if (flags.json) {
    writeJson(rt, { ok: allOk, workspaceDir, trustRoot, harnesses: results });
  }
  emitPreflightOutput(rt, results, {
    asJson: Boolean(flags.json),
    singleTarget: flags.harness !== undefined,
    allOk,
  });
  return allOk ? 0 : EXIT_PRECONDITION;
}
