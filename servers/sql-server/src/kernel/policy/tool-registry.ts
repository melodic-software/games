import { ToolInputError } from "./refusals.ts";
import {
  assertWritePreconditions,
  attachEnvironment,
  decideTarget,
  type MutableStatsFields,
  projectRefusal,
  recordErrorStats,
  recordStats,
  resultStats,
  runConfigTool,
  runRegistrationTool,
  type ToolCallContext,
  type ToolEntry,
  type ToolRegistry,
  type ToolRegistryOptions,
  type ToolRegistryState,
} from "./tool-dispatch.ts";
import {
  checkAnnotations,
  checkArguments,
  deepFreeze,
  STATEMENT_CLASSES,
  type StatementClass,
  withoutApprovalFlag,
} from "./tool-validation.ts";

export type {
  RegistryBinding,
  ServedEnvironment,
  ToolCallClock,
  ToolCallContext,
  ToolEntry,
  ToolRegistry,
  ToolRegistryOptions,
  ToolRegistryState,
} from "./tool-dispatch.ts";
export {
  databaseProperty,
  environmentProperty,
  MAX_RESULT_SIZE_CHARS,
  nonEmptyString,
  REQUIRES_USER_INTERACTION,
  RESULT_SIZE_CHARS_LIMIT,
  type StatementClass,
  schemaProperty,
  type ToolAnnotations,
  type ToolDefinition,
  type ToolInputSchema,
  type ToolPropertySchema,
} from "./tool-validation.ts";

export function createToolRegistry(
  entries: readonly ToolEntry[],
  { approvalOptOut = false }: ToolRegistryOptions = {},
): ToolRegistry {
  const byName = new Map<string, ToolEntry>();
  for (const { definition: given, statementClass, handler } of entries) {
    const name = given?.name;
    if (typeof name !== "string" || name === "") {
      throw new TypeError("a tool entry has no definition name");
    }
    if (byName.has(name)) {
      throw new TypeError(`the tool ${name} has two entries`);
    }
    if (!STATEMENT_CLASSES.includes(statementClass)) {
      throw new TypeError(`the tool ${name} has no statement class`);
    }
    if (typeof handler !== "function") {
      throw new TypeError(`the tool ${name} has no handler`);
    }
    const definition =
      approvalOptOut && statementClass === "write" ? withoutApprovalFlag(given) : given;
    checkAnnotations(name, statementClass, definition, { approvalOptOut });
    byName.set(
      name,
      Object.freeze({ definition: deepFreeze(definition), statementClass, handler }),
    );
  }
  const tools = Object.freeze([...byName.values()].map((entry) => entry.definition));

  function resolveServed(
    state: ToolRegistryState,
    environment: string,
    statementClass: StatementClass,
    context: ToolCallContext,
  ) {
    const served = state.environments.get(environment);
    if (served === undefined) {
      throw new ToolInputError(
        `environment ${JSON.stringify(environment)} is not in this registration's allow-list`,
        { code: "environment-not-allowed" },
      );
    }
    const fenced = projectRefusal(served.binding, state, context);
    if (fenced !== undefined) {
      throw fenced;
    }
    const unapproved = approvalOptOut && statementClass === "write";
    if (unapproved && !served.binding.local) {
      throw new ToolInputError(
        `environment ${environment} does not declare local true, so a registration started with --no-approval takes no writes to it`,
        { code: "write-not-opted-in", environment },
      );
    }
    return { served, unapproved };
  }

  async function run(
    entry: ToolEntry,
    state: ToolRegistryState,
    args: unknown,
    context: ToolCallContext,
    fields: MutableStatsFields,
  ): Promise<unknown> {
    if (entry.statementClass === "config") {
      return runConfigTool(entry, state, args, context);
    }
    if (state.failure !== undefined) {
      throw new ToolInputError(state.failure, { code: "config-invalid" });
    }
    if (entry.statementClass === "registration") {
      return runRegistrationTool(entry, state, context);
    }
    assertWritePreconditions(entry.statementClass, state);
    const checked = checkArguments(entry.definition, args);
    const { environment, database } = decideTarget(entry, state, checked, context);
    fields.environment = environment;
    const { served, unapproved } = resolveServed(state, environment, entry.statementClass, context);
    const { binding, executor, writeExecutor, audit } = served;
    const { signal, startedAt, client, clock } = context;
    try {
      return await entry.handler({
        executor,
        writeExecutor,
        binding,
        database,
        args: checked,
        signal,
        startedAt,
        client,
        audit,
        clock,
        unapproved,
      });
    } catch (error) {
      attachEnvironment(error, environment);
      throw error;
    }
  }

  return Object.freeze({
    tools,
    has: (name: string) => byName.has(name),
    async call(
      state: ToolRegistryState,
      name: string,
      args?: unknown,
      context: ToolCallContext = {},
    ): Promise<unknown> {
      const entry = byName.get(name);
      if (entry === undefined) {
        throw new ToolInputError(`unknown tool ${name}`);
      }
      const fields: MutableStatsFields = { tool: name };
      try {
        const data = await run(entry, state, args, context, fields);
        recordStats(context, { ...fields, ...resultStats(data) });
        return data;
      } catch (error) {
        recordErrorStats(context, fields, error);
        throw error;
      }
    },
  });
}
