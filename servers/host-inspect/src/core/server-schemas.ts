import { z } from "zod";

import type { ResolvedHostInspectConfig, TargetConfig } from "./config-types.ts";

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const TargetSummarySchema = z.object({
  name: z.string(),
  label: z.string().optional(),
  transport: z.string(),
  os: z.string(),
  hasReposRoot: z.boolean(),
  worktreeRootCount: z.number().int(),
  reachable: z.boolean().optional(),
  latencyMs: z.number().optional(),
  error: z.string().optional(),
});

export const LIST_TARGETS_OUTPUT_SCHEMA = {
  configSource: z.string(),
  targets: z.array(TargetSummarySchema),
};

export const PROBE_RESULTS_OUTPUT_SCHEMA = {
  configSource: z.string(),
  results: z.array(z.record(z.string(), z.unknown())),
};

export const WORKSPACE_RESULTS_OUTPUT_SCHEMA = {
  configSource: z.string(),
  results: z.array(
    z.looseObject({
      target: z.string(),
      truncated: z.boolean().describe("True when discovery found more than maxRepos repositories."),
      partial: z.boolean().optional(),
    }),
  ),
};

export function selectServerTargets(
  config: ResolvedHostInspectConfig,
  targetName: string | undefined,
):
  | { readonly ok: true; readonly targets: readonly TargetConfig[] }
  | { readonly ok: false; readonly message: string } {
  if (targetName === undefined || targetName.trim() === "") {
    return { ok: true, targets: config.targets };
  }
  const normalized = targetName.trim().toLowerCase();
  const match = config.targets.find((t) => t.name.toLowerCase() === normalized);
  if (match === undefined) {
    const names = config.targets.map((t) => t.name).join(", ");
    return { ok: false, message: `Unknown target "${targetName}". Available targets: ${names}` };
  }
  return { ok: true, targets: [match] };
}
