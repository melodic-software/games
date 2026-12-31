import type { Session } from "../../kernel/session/session.ts";
import type { SessionLease } from "../../kernel/session/session-lease.ts";
import {
  classifyScriptError,
  createProbe,
  executeScriptBatches,
  finalizeScriptRun,
  type ScriptRunLimits,
  type ScriptRunResult,
} from "./runner-batches.ts";
import {
  beforeSend,
  checkModules,
  LINKED_SERVER_REFUSAL,
  precheckBatch,
  SERVER_TRIGGER_REFUSAL,
  VIEW_DEFINITION_REFUSAL,
} from "./runner-precheck.ts";
import { buildSignature, type ScriptSignature } from "./signature.ts";
import { commitCount, type ScriptBatch } from "./statement.ts";

export { LINKED_SERVER_REFUSAL, precheckBatch, SERVER_TRIGGER_REFUSAL, VIEW_DEFINITION_REFUSAL };

export const RUNNER_LEVELS = 2;

export interface MonotonicClock {
  monotonic(): number;
}

interface ScriptRunRequest {
  readonly database: string;
  readonly batches: readonly ScriptBatch[];
  readonly limits: ScriptRunLimits;
  readonly clock: MonotonicClock;
  readonly dry?: ScriptSignature | undefined;
  readonly unapproved?: boolean | undefined;
}

interface ScriptRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
}

export interface ScriptOperations {
  runScript(request: ScriptRunRequest, options?: ScriptRunOptions): Promise<ScriptRunResult>;
}

export const scriptOperations = (session: Session): ScriptOperations => ({
  async runScript(
    { database, batches, limits, clock, dry, unapproved = false },
    { signal, startedAt } = {},
  ) {
    const began = clock.monotonic();
    const remaining = (): number => limits.totalMs - (clock.monotonic() - began);
    let lease: SessionLease;
    try {
      lease = await session.lease(database, { signal, startedAt });
    } catch (error: unknown) {
      throw beforeSend(error);
    }
    const state = { scriptSent: false };
    const levels = RUNNER_LEVELS + commitCount(batches);
    try {
      await checkModules(lease, batches, { unapproved, timeoutMs: limits.batchTimeoutMs });
      await lease.request(Array(levels).fill("BEGIN TRANSACTION;").join(" "), {
        timeoutMs: limits.batchTimeoutMs,
      });
      const probe = createProbe(lease, limits, remaining);
      const baseline = await probe();
      if (baseline.trancount !== levels) {
        throw new Error(
          `the runner's transaction levels did not open (@@TRANCOUNT ${baseline.trancount})`,
        );
      }
      const observed = await executeScriptBatches({
        lease,
        batches,
        limits,
        levels,
        remaining,
        probe,
        baseline,
        state,
      });
      const signature = buildSignature({ baseline: baseline.rows, batches: observed });
      return await finalizeScriptRun({ lease, probe, limits, levels, dry, signature });
    } catch (error: unknown) {
      await lease.abort();
      throw classifyScriptError(error, state.scriptSent);
    } finally {
      await lease.release();
    }
  },
});
