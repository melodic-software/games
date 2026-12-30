import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { parseConfig, type SqlServerConfig } from "../core/config.ts";
import {
  CATALOG,
  isPlainRecord,
  OutcomeError,
  type RefusalPayload,
  ToolInputError,
} from "../core/outcomes.ts";
import { approvalOptOutProblems, type BoundEnvironment, bindAllowList } from "../core/policy.ts";
import type { Redactor } from "../core/redactor.ts";
import {
  buildConfigHeldNote,
  buildDatabaseChanges,
  buildPendingState,
  type ConfigHeldNote,
  type PendingReloadState,
} from "../core/reload-notes.ts";
import { planReload } from "../core/reload-plan.ts";

export interface ConfigControllerOptions {
  readonly config?: SqlServerConfig | undefined;
  readonly configError?: string | undefined;
  readonly configSource?: (() => SqlServerConfig) | undefined;
  readonly allowedEnvironments?: readonly string[] | undefined;
  readonly writeEnabled: boolean;
  readonly now: () => number;
  readonly onRetire?: (environment: string) => void;
}

export interface ConfigController {
  readonly environments: Map<string, BoundEnvironment>;
  readonly allowedEnvs: readonly string[];
  readonly configFailure: string | undefined;
  refresh(): void;
  assertOpen(environment: string): void;
  heldNote(): ConfigHeldNote | undefined;
}

function validateCandidate(candidate: SqlServerConfig): string | undefined {
  try {
    parseConfig(candidate);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function bindActiveEnvironments(
  config: SqlServerConfig,
  allowedEnvs: readonly string[],
  writeEnabled: boolean,
): Map<string, BoundEnvironment> {
  const present = allowedEnvs.filter((name) => Object.hasOwn(config.environments, name));
  return bindAllowList(config, present, { write: writeEnabled });
}

export function createConfigController(options: ConfigControllerOptions): ConfigController {
  const allowedEnvs =
    options.allowedEnvironments ?? Object.keys(options.config?.environments ?? {});
  const environments = new Map<string, BoundEnvironment>();
  const closed = new Map<string, string>();
  let inForce: SqlServerConfig | undefined = options.config;
  let lastSeenJson: string | undefined =
    options.config === undefined ? undefined : JSON.stringify(options.config);
  let pending: PendingReloadState | undefined;
  let closedSince: number | undefined;
  let configFailure: string | undefined = options.configError;

  if (configFailure === undefined && inForce !== undefined) {
    try {
      for (const [name, binding] of bindAllowList(inForce, allowedEnvs, {
        write: options.writeEnabled,
      })) {
        environments.set(name, binding);
      }
    } catch (error) {
      configFailure = error instanceof Error ? error.message : String(error);
    }
  }

  const syncBindings = (nextInForce: SqlServerConfig): void => {
    const rebound = bindActiveEnvironments(nextInForce, allowedEnvs, options.writeEnabled);
    for (const name of [...environments.keys()]) {
      if (!rebound.has(name)) {
        environments.delete(name);
        options.onRetire?.(name);
      }
    }
    for (const [name, binding] of rebound) {
      const prev = environments.get(name);
      if (prev === undefined || JSON.stringify(prev) !== JSON.stringify(binding)) {
        environments.set(name, binding);
        options.onRetire?.(name);
      }
    }
  };

  return {
    environments,
    allowedEnvs,
    get configFailure() {
      return configFailure;
    },
    refresh(): void {
      if (options.configSource === undefined) {
        return;
      }
      const next = options.configSource();
      const serialized = JSON.stringify(next);
      if (serialized === lastSeenJson) {
        return;
      }
      lastSeenJson = serialized;
      const plan = planReload(inForce, next, validateCandidate);
      const databases = buildDatabaseChanges(plan, next, allowedEnvs, pending);
      const timestamp = options.now();
      pending = buildPendingState(plan, databases, timestamp);
      for (const entry of plan.closed) {
        if (!closed.has(entry.environment)) {
          closed.set(entry.environment, entry.reason);
          closedSince ??= timestamp;
          options.onRetire?.(entry.environment);
        }
      }
      if (plan.config !== undefined && plan.applied.length > 0) {
        inForce = plan.config;
        syncBindings(inForce);
      }
    },
    assertOpen(environment: string): void {
      const reason = closed.get(environment);
      if (reason !== undefined) {
        throw new ToolInputError(`environment ${environment} is closed: ${reason}`, {
          code: "environment-closed",
          environment,
        });
      }
    },
    heldNote(): ConfigHeldNote | undefined {
      return buildConfigHeldNote({ pending, closed, closedSince });
    },
  };
}

function attachHeldNote(data: unknown, held: ConfigHeldNote | undefined): unknown {
  if (held === undefined || !isPlainRecord(data)) {
    return data;
  }
  return {
    ...data,
    ...(held.widening.length > 0 ? { pendingWidening: held.widening } : {}),
    configHeld: held,
  };
}

export function scrubToolResult(
  data: unknown,
  redactor: Redactor,
  held: ConfigHeldNote | undefined,
): CallToolResult {
  return {
    content: [
      { type: "text", text: redactor.redactValues(JSON.stringify(attachHeldNote(data, held))) },
    ],
  };
}

function makeErrorResult(
  message: string,
  refusal: RefusalPayload,
  held: ConfigHeldNote | undefined,
): CallToolResult {
  return {
    content: [{ type: "text", text: `${message}\n${JSON.stringify(refusal)}` }],
    structuredContent: {
      ...refusal,
      message,
      ...(held === undefined ? {} : { configHeld: held }),
      ...(held !== undefined && held.widening.length > 0 ? { pendingWidening: held.widening } : {}),
    },
    isError: true,
  };
}

export function formatToolError(
  error: unknown,
  tool: string,
  redactor: Redactor,
  held: ConfigHeldNote | undefined,
): CallToolResult {
  if (error instanceof ToolInputError) {
    return makeErrorResult(redactor.redact(error.message), error.refusal, held);
  }
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = redactor.redact(`the ${tool} call failed: ${rawMessage}`);
  if (error instanceof OutcomeError) {
    return makeErrorResult(message, error.refusal, held);
  }
  return makeErrorResult(message, { code: "internal", next: CATALOG.internal }, held);
}

export function resolveUnapprovedWrites(input: {
  readonly approvalOptOut?: boolean | undefined;
  readonly writeEnabled?: boolean | undefined;
  readonly config?: SqlServerConfig | undefined;
  readonly configFailure: string | undefined;
  readonly allowedEnvs: readonly string[];
  readonly log: (line: string) => void;
}): boolean {
  if (!input.approvalOptOut) {
    return false;
  }
  const problems =
    input.configFailure === undefined
      ? approvalOptOutProblems(input.config, input.allowedEnvs, {
          write: Boolean(input.writeEnabled),
        })
      : [input.configFailure];
  if (problems.length === 0) {
    return true;
  }
  for (const problem of problems) {
    input.log(`sql-server: --no-approval ignored: ${problem}`);
  }
  return false;
}
