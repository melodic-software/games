import { createHash, randomUUID } from "node:crypto";

import {
  type EffectiveScriptSettings,
  SCRIPT_TOKEN_LIFETIME_MS,
  scriptSettings,
} from "../../kernel/config/defaults.ts";
import type { EnvironmentBinding } from "../../kernel/config/types.ts";
import {
  type AuditSink,
  acceptClient,
  closeRecord,
  openRecord,
  requireAudit,
} from "../../kernel/policy/audited-call.ts";
import { type RefusalCode, ToolInputError } from "../../kernel/policy/refusals.ts";
import { configFingerprint } from "../../kernel/session/config-fingerprint.ts";
import type { MonotonicClock, ScriptOperations } from "./runner.ts";
import type { ScriptSignature } from "./signature.ts";
import { checkScript, type ScriptBatch } from "./statement.ts";
import {
  createTokenStore,
  type ScriptTokenBinding,
  type ScriptTokenStore,
  scriptDigest,
} from "./token-store.ts";

export interface StoredDryRunSignature extends ScriptSignature {
  readonly dryRunId?: string;
}

interface RedeemedDryRun {
  readonly signature: ScriptSignature;
  readonly dryRunId?: string | undefined;
}

export interface ScriptToolContext<TArgs = { readonly scriptText: string }> {
  readonly writeExecutor: ScriptOperations;
  readonly binding: EnvironmentBinding;
  readonly database: string;
  readonly args: TArgs;
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
  readonly client?: string | undefined;
  readonly audit?: AuditSink | undefined;
  readonly clock?: MonotonicClock | undefined;
  readonly unapproved?: boolean | undefined;
}

export const PROCESS_CLOCK: Readonly<MonotonicClock> = Object.freeze({
  monotonic: () => performance.now(),
});

const STORES = new WeakMap<MonotonicClock, ScriptTokenStore<StoredDryRunSignature>>();

export const storeFor = (
  clock: MonotonicClock = PROCESS_CLOCK,
): ScriptTokenStore<StoredDryRunSignature> => {
  let store = STORES.get(clock);
  if (store === undefined) {
    store = createTokenStore<StoredDryRunSignature>({
      monotonicNow: () => clock.monotonic(),
      lifetimeMs: SCRIPT_TOKEN_LIFETIME_MS,
    });
    STORES.set(clock, store);
  }
  return store;
};

const UNKNOWN_TOKEN: readonly [RefusalCode, string] = [
  "script-token-unknown",
  "the token is not one this server issued, or the server restarted since; run script_dry_run again",
];

export const TOKEN_REFUSALS: Readonly<
  Record<
    "unknown" | "incomplete" | "reused" | "expired" | "mismatch",
    readonly [RefusalCode, string]
  >
> = Object.freeze({
  unknown: UNKNOWN_TOKEN,
  incomplete: UNKNOWN_TOKEN,
  reused: ["script-token-reused", "the token was already presented once; run script_dry_run again"],
  expired: ["script-token-expired", "the token is past its lifetime; run script_dry_run again"],
  mismatch: [
    "script-token-mismatch",
    "the token was issued for another script, environment, database, server, login or config; run script_dry_run again",
  ],
});

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

export function tokenBinding(
  binding: EnvironmentBinding,
  database: string,
  scriptText: string,
): ScriptTokenBinding {
  const data = JSON.parse(JSON.stringify(binding)) as Record<string, unknown>;
  return {
    digest: scriptDigest(scriptText),
    environment: binding.environment,
    database,
    serverIdentity:
      binding.expect === undefined
        ? "unasserted"
        : JSON.stringify([binding.expect.serverName ?? null, binding.expect.engineEdition ?? null]),
    principalKey: sha(JSON.stringify(binding.write?.auth)),
    configFingerprint: configFingerprint({ binding: data, scripts: scriptSettings(binding) }),
  };
}

function checked(
  binding: EnvironmentBinding,
  scriptText: string,
  settings: EffectiveScriptSettings,
): { readonly batches: ScriptBatch[] } {
  const verdict = checkScript(scriptText, { maxBytes: settings.maxBytes });
  if (!verdict.ok) {
    const where =
      verdict.batch !== undefined && verdict.batch > 0
        ? ` (batch ${verdict.batch}${verdict.line === undefined ? "" : `, line ${verdict.line}`})`
        : "";
    throw new ToolInputError(
      `the script was refused by rule ${verdict.rule}${where}: ${verdict.reason}`,
      { code: "script-refused", environment: binding.environment },
    );
  }
  return { batches: verdict.batches };
}

interface RunCallBody<TResult extends { readonly outcome: string }> {
  redeem?(): Promise<RedeemedDryRun>;
  run(context: {
    readonly batches: ScriptBatch[];
    readonly settings: EffectiveScriptSettings;
    readonly redeemed: RedeemedDryRun | undefined;
    readonly pendingId: string | undefined;
  }): Promise<TResult>;
}

export async function runScriptCall<TResult extends { readonly outcome: string }>(
  { binding, database, args, client, audit }: ScriptToolContext,
  tool: string,
  body: RunCallBody<TResult>,
) {
  const settings = scriptSettings(binding);
  acceptClient(binding, client, "script");
  requireAudit(binding, audit, "script");
  const redeemed = await body.redeem?.();
  const prepared = checked(binding, args.scriptText, settings);
  const echo = {
    environment: binding.environment,
    database,
    limits: { ...settings.limits },
    maxBytes: settings.maxBytes,
  };
  const pendingId = await openRecord(
    audit,
    {
      callId: randomUUID(),
      environment: binding.environment,
      database,
      tool,
      statementKind: "SCRIPT",
      statementText: args.scriptText,
      keepText: Boolean(binding.audit?.scripts?.keepText),
      ...(binding.expect === undefined ? {} : { serverIdentity: { ...binding.expect } }),
      ...(redeemed?.dryRunId === undefined ? {} : { dryRunId: redeemed.dryRunId }),
    },
    "script",
  );
  let result: TResult;
  try {
    result = await body.run({ ...prepared, settings, redeemed, pendingId });
  } catch (error: unknown) {
    const shape =
      typeof error === "object" && error !== null
        ? (error as { readonly cancelled?: unknown; readonly code?: unknown })
        : {};
    const recorded = await closeRecord(audit, pendingId, {
      outcome: shape.cancelled ? "failed-before-send" : (shape.code ?? "unknown"),
    });
    if (!recorded && typeof error === "object" && error !== null && !Object.isFrozen(error)) {
      (error as { auditFailed?: boolean }).auditFailed = true;
    }
    throw error;
  }
  const recorded = await closeRecord(audit, pendingId, { outcome: result.outcome });
  return { ...echo, ...result, ...(recorded ? {} : { auditFailed: true }) };
}
