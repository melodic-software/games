import { resolve } from "node:path";
import { type ParseArgsConfig, parseArgs } from "node:util";

import type {
  CapabilityProbePort,
  ProcessExecPort,
  ProviderCapabilityCheck,
  ProviderCatalogPort,
  ProviderDescriptor,
  TrustedPolicy,
} from "../core/ports.ts";
import type { RepoConfigLoadResult } from "./config-loader.ts";
import { EXIT_PRECONDITION, formatCapabilityAdvisory, formatMissingProvider } from "./preflight.ts";

export interface CliRuntime {
  readonly catalog: ProviderCatalogPort;
  readonly exec: ProcessExecPort;
  readonly probe: CapabilityProbePort;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly loadTrusted: (explicitPath?: string) => Promise<TrustedPolicy>;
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
  rt.stderr(`agent-runner: ${message}\n`);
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

export async function handleProviders(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = readCliOptions(args, {
    json: { type: "boolean", default: false },
  });
  const list = rt.catalog.list();
  if (flags.json) {
    writeJson(rt, { providers: list });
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
  providerId: string | undefined,
  rt: CliRuntime,
): readonly ProviderDescriptor[] | undefined {
  if (providerId === undefined) {
    return rt.catalog.list();
  }
  const found = rt.catalog.get(providerId);
  if (found === undefined) {
    rejectUsage(rt, `unknown provider "${providerId}"`);
    return undefined;
  }
  return [found];
}

function emitPreflightOutput(
  rt: CliRuntime,
  results: readonly ProviderCapabilityCheck[],
  options: {
    readonly asJson: boolean;
    readonly singleTarget: boolean;
    readonly allOk: boolean;
  },
): void {
  for (const item of results) {
    if (!item.ok) {
      if (options.singleTarget || !options.allOk) {
        rt.stderr(`${formatMissingProvider(item)}\n`);
      }
      continue;
    }
    if (!options.asJson) {
      rt.stdout(
        `preflight: ${item.providerId} ok (binary=${item.resolvedPath}, stream=${item.streamFormat})\n`,
      );
    }
    for (const advisory of item.advisories) {
      rt.stderr(`${formatCapabilityAdvisory(advisory)}\n`);
    }
  }
}

export async function handlePreflight(args: readonly string[], rt: CliRuntime): Promise<number> {
  const flags = readCliOptions(args, {
    provider: { type: "string" },
    cwd: { type: "string" },
    binary: { type: "string" },
    config: { type: "string" },
    json: { type: "boolean", default: false },
  });
  if (flags.binary !== undefined && flags.provider === undefined) {
    return rejectUsage(rt, "preflight --binary requires --provider");
  }
  const workspaceDir = flags.cwd === undefined ? rt.cwd : resolve(rt.cwd, flags.cwd);
  const trusted = await rt.loadTrusted(flags.config);
  const targets = selectPreflightTargets(flags.provider, rt);
  if (targets === undefined) {
    return EXIT_PRECONDITION;
  }
  const results: ProviderCapabilityCheck[] = [];
  for (const descriptor of targets) {
    const fromCli = flags.provider !== undefined && flags.binary !== undefined;
    const trustedPath = Object.hasOwn(trusted.binaryOverrides, descriptor.id)
      ? trusted.binaryOverrides[descriptor.id]
      : undefined;
    const override = fromCli ? flags.binary : trustedPath;
    const check = await rt.probe.probeProvider(descriptor, {
      env: rt.env,
      workspaceDir,
      ...(override === undefined ? {} : { binaryOverride: override, binaryFromCli: fromCli }),
    });
    results.push(check);
  }
  const allOk =
    flags.provider === undefined
      ? results.some((item) => item.ok)
      : results.every((item) => item.ok);
  if (flags.json) {
    writeJson(rt, { ok: allOk, workspaceDir, providers: results });
  }
  emitPreflightOutput(rt, results, {
    asJson: Boolean(flags.json),
    singleTarget: flags.provider !== undefined,
    allOk,
  });
  return allOk ? 0 : EXIT_PRECONDITION;
}
