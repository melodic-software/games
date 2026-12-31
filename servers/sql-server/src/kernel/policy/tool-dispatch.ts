import {
  type AccessDecision,
  type AccessDecisionArgs,
  type AccessEnvironmentBinding,
  decide,
} from "./access-decision.ts";
import { type FenceCheck, fenceRefusal, type ProjectFence } from "./project-fence.ts";
import { ToolInputError, WRITE_NOT_OPTED_IN } from "./refusals.ts";
import { checkArguments, type StatementClass, type ToolDefinition } from "./tool-validation.ts";

export interface RegistryBinding extends AccessEnvironmentBinding {
  readonly allowedProjectRoots?: readonly string[] | undefined;
  readonly local?: boolean | undefined;
}

export interface ServedEnvironment {
  readonly binding: RegistryBinding;
  readonly executor?: unknown;
  readonly writeExecutor?: unknown;
  readonly audit?: unknown;
}

export interface ToolRegistryState {
  readonly failure?: string | undefined;
  readonly invalid?: string | undefined;
  readonly write?: boolean | undefined;
  readonly config?: unknown;
  readonly environments: ReadonlyMap<string, ServedEnvironment>;
  readonly closed?: ReadonlyMap<string, string> | undefined;
  readonly fences?: ReadonlyMap<string, ProjectFence> | undefined;
}

export interface ToolCallClock {
  monotonic(): number;
}

export interface ToolCallContext {
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
  readonly client?: string | undefined;
  readonly clock?: ToolCallClock | undefined;
  readonly fence?: FenceCheck | undefined;
  readonly stats?: ((fields: Readonly<Record<string, unknown>>) => void) | undefined;
}

export interface ToolEntry {
  readonly definition: ToolDefinition;
  readonly statementClass: StatementClass;
  readonly handler: (input: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface ToolRegistryOptions {
  readonly approvalOptOut?: boolean | undefined;
}

export interface ToolRegistry {
  readonly tools: readonly ToolDefinition[];
  has(name: string): boolean;
  call(
    state: ToolRegistryState,
    name: string,
    args?: unknown,
    context?: ToolCallContext,
  ): Promise<unknown>;
}

export interface MutableStatsFields {
  tool: string;
  environment?: string;
}

interface ResultShape {
  readonly rowCount?: unknown;
  readonly rows?: unknown;
  readonly outcome?: unknown;
  readonly truncated?: unknown;
}

interface ErrorStatsShape {
  readonly cancelled?: unknown;
  readonly outcome?: unknown;
  readonly code?: unknown;
}

function policyDecision(
  state: ToolRegistryState,
  statementClass: StatementClass,
  args: AccessDecisionArgs,
): AccessDecision {
  const policy = {
    failure: state.failure,
    write: state.write,
    environments: new Map([...state.environments].map(([name, served]) => [name, served.binding])),
    closed: state.closed,
  };
  try {
    return decide(policy, statementClass, args);
  } catch (error) {
    if (error instanceof ToolInputError) {
      throw error;
    }
    throw Object.assign(
      new ToolInputError("the policy check failed, so the call was refused", {
        code: "policy-error",
      }),
      { cause: error },
    );
  }
}

export function projectRefusal(
  binding: RegistryBinding,
  state: ToolRegistryState,
  context: ToolCallContext,
): ToolInputError | undefined {
  const roots = binding.allowedProjectRoots;
  if (roots === undefined) {
    return undefined;
  }
  const fence = state.fences?.get(binding.environment) ?? {
    roots: [],
    unresolved: [],
    count: roots.length,
  };
  return fenceRefusal(binding.environment, fence, context.fence);
}

export function resultStats(data: unknown): Record<string, unknown> {
  const shape = typeof data === "object" && data !== null ? (data as ResultShape) : undefined;
  const rows = shape?.rowCount ?? (Array.isArray(shape?.rows) ? shape.rows.length : undefined);
  return {
    outcome: typeof shape?.outcome === "string" ? shape.outcome : "ok",
    ...(Number.isInteger(rows) ? { rows } : {}),
    ...(typeof shape?.truncated === "boolean" ? { truncated: shape.truncated } : {}),
  };
}

export function recordStats(
  context: ToolCallContext,
  fields: Readonly<Record<string, unknown>>,
): void {
  if (typeof context.stats !== "function") {
    return;
  }
  try {
    const durationMs =
      context.startedAt === undefined || context.clock === undefined
        ? undefined
        : context.clock.monotonic() - context.startedAt;
    context.stats({
      ...fields,
      ...(context.client === undefined ? {} : { client: context.client }),
      ...(durationMs === undefined ? {} : { durationMs }),
    });
  } catch {
    // Why: stats recording is best-effort telemetry and must not fail or mask the tool call.
  }
}

export function runConfigTool(
  entry: ToolEntry,
  state: ToolRegistryState,
  args: unknown,
  context: ToolCallContext,
): Promise<unknown> | unknown {
  const checked = checkArguments(entry.definition, args);
  if (state.config === undefined) {
    throw new ToolInputError("this server reads no config file, so there is none to change", {
      code: "config-invalid",
    });
  }
  return entry.handler({ args: checked, config: state.config, inside: context.fence });
}

export function runRegistrationTool(
  entry: ToolEntry,
  state: ToolRegistryState,
  context: ToolCallContext,
): Promise<unknown> | unknown {
  const reachable = new Map(
    [...state.environments].filter(
      ([, served]) => projectRefusal(served.binding, state, context) === undefined,
    ),
  );
  return entry.handler({ environments: reachable, closed: state.closed, config: state.config });
}

export function assertWritePreconditions(
  statementClass: StatementClass,
  state: ToolRegistryState,
): void {
  if (statementClass !== "write") {
    return;
  }
  if (state.invalid !== undefined) {
    throw new ToolInputError(state.invalid, { code: "config-invalid" });
  }
  if (!state.write) {
    throw new ToolInputError(WRITE_NOT_OPTED_IN, { code: "write-not-opted-in" });
  }
}

function policyRefusalOrError(
  state: ToolRegistryState,
  context: ToolCallContext,
  error: unknown,
): unknown {
  const envName =
    typeof error === "object" && error !== null
      ? (error as { readonly environment?: unknown }).environment
      : undefined;
  const served = typeof envName === "string" ? state.environments.get(envName) : undefined;
  return (
    (served === undefined ? undefined : projectRefusal(served.binding, state, context)) ?? error
  );
}

export function decideTarget(
  entry: ToolEntry,
  state: ToolRegistryState,
  checked: Record<string, unknown>,
  context: ToolCallContext,
): AccessDecision {
  try {
    return policyDecision(state, entry.statementClass, checked as AccessDecisionArgs);
  } catch (error) {
    throw policyRefusalOrError(state, context, error);
  }
}

export function attachEnvironment(error: unknown, environment: string): void {
  if (typeof error !== "object" || error === null || Object.isFrozen(error)) {
    return;
  }
  const target = error as { environment?: unknown };
  if (target.environment === undefined) {
    target.environment = environment;
  }
}

export function recordErrorStats(
  context: ToolCallContext,
  fields: MutableStatsFields,
  error: unknown,
): void {
  const obj = typeof error === "object" && error !== null ? (error as ErrorStatsShape) : undefined;
  if (!obj?.cancelled) {
    recordStats(context, { ...fields, outcome: obj?.outcome ?? obj?.code ?? "internal" });
  }
}
