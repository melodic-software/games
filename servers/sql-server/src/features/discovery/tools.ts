import { describeEnvironment } from "../../kernel/config/describe.ts";
import type { EnvironmentBinding } from "../../kernel/config/types.ts";
import {
  databaseProperty,
  environmentProperty,
  MAX_RESULT_SIZE_CHARS,
  nonEmptyString,
  RESULT_SIZE_CHARS_LIMIT,
  schemaProperty,
  type ToolEntry,
} from "../../kernel/policy/tool-registry.ts";
import { compareCodeUnits } from "../../kernel/policy/values.ts";
import type { ConfigHandle } from "../../kernel/session/config-generation-types.ts";
import { type DiscoveryOperations, discoveryOperations } from "./operations.ts";

export { type DiscoveryOperations, discoveryOperations };

const withSchema = <T extends Record<string, unknown>>(
  request: T,
  schema: string | undefined,
): T & { readonly schema?: string } => (schema === undefined ? request : { ...request, schema });

const MAX_SCHEMAS = 50;

const schemaList = ({
  schema,
  schemas,
}: {
  readonly schema?: string | undefined;
  readonly schemas?: readonly string[] | undefined;
}): string[] | undefined =>
  schema === undefined && schemas === undefined
    ? undefined
    : [...new Set([...(schemas ?? []), ...(schema === undefined ? [] : [schema])])];

interface DescribeEnvironmentsInput {
  readonly environments: ReadonlyMap<string, { readonly binding: EnvironmentBinding }>;
  readonly closed?: ReadonlyMap<string, string> | undefined;
  readonly config?: ConfigHandle | undefined;
}

interface DiscoveryToolInput<TArgs = Record<string, unknown>> {
  readonly executor: DiscoveryOperations;
  readonly binding: EnvironmentBinding;
  readonly database: string;
  readonly args: TArgs;
  readonly signal?: AbortSignal | undefined;
  readonly startedAt?: number | undefined;
}

export const DESCRIBE_ENVIRONMENTS: ToolEntry = {
  definition: {
    name: "describe_environments",
    title: "Describe the environments this registration serves",
    description:
      "Lists each environment in this registration's allow-list with its database names and patterns, default database, " +
      "read mode, whether it is local and its reads are checked by the reject list, write and script modes, " +
      "and the limits and config fingerprint in force, which apply_config takes unless a configHeld or configInvalid note names another. " +
      "It reaches no database. Pass one of these names as environment to the other tools.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true },
  },
  statementClass: "registration",
  handler: async (input) => {
    const {
      environments,
      closed = new Map<string, string>(),
      config,
    } = input as unknown as DescribeEnvironmentsInput;
    const fingerprint = config?.fingerprint();
    return {
      environments: [...environments.values()].map(({ binding }) => describeEnvironment(binding)),
      ...(closed.size === 0
        ? {}
        : { closed: [...closed].map(([environment, reason]) => ({ environment, reason })) }),
      ...(fingerprint === undefined ? {} : { fingerprint }),
    };
  },
};

export const DISCOVERY_TOOLS: readonly ToolEntry[] = [
  {
    definition: {
      name: "list_databases",
      title: "List databases",
      description:
        "Lists the databases on one environment's server that its allow-list admits, sorted. " +
        "complete is false, with a reason, when the server may hold more.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: { environment: environmentProperty },
      },
      annotations: { readOnlyHint: true },
    },
    statementClass: "read",
    handler: async (input) => {
      const { executor, binding, database, signal, startedAt } =
        input as unknown as DiscoveryToolInput;
      const { names, complete, reason } = await executor.listDatabases(
        { database },
        { signal, startedAt },
      );
      return {
        databases: names.filter((name) => binding.allows(name)).sort(compareCodeUnits),
        complete,
        ...(reason === undefined ? {} : { reason }),
      };
    },
  },
  {
    definition: {
      name: "list_objects",
      title: "List schemas, tables and views",
      description:
        "Lists the schemas, tables and views the read login sees in one database, or in schema or schemas. " +
        "Returns schemas and objects (schema, name, type), with truncated true when the row cap cut a list. " +
        "describe_object gives columns.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          environment: environmentProperty,
          database: databaseProperty,
          schema: nonEmptyString("List only objects in this schema."),
          schemas: { type: "array", items: { type: "string" }, minItems: 1, maxItems: MAX_SCHEMAS },
        },
      },
      annotations: { readOnlyHint: true },
      _meta: { [MAX_RESULT_SIZE_CHARS]: RESULT_SIZE_CHARS_LIMIT },
    },
    statementClass: "read",
    handler: async (input) => {
      const { executor, database, args, signal, startedAt } =
        input as unknown as DiscoveryToolInput<{
          readonly schema?: string;
          readonly schemas?: readonly string[];
        }>;
      const schemas = schemaList(args);
      return executor.listObjects(schemas === undefined ? { database } : { database, schemas }, {
        signal,
        startedAt,
      });
    },
  },
  {
    definition: {
      name: "describe_object",
      title: "Describe a table or view",
      description:
        "Describes one table or view. Without schema it looks in the login's default schema, " +
        "then in the one schema holding the name; a name in several schemas is an error naming them. " +
        "Returns columns (name, type, maxLength, precision, scale, nullable, default), keys, indexes and truncated; " +
        "a table or view the read login cannot see is an error.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          environment: environmentProperty,
          database: databaseProperty,
          schema: schemaProperty,
          name: nonEmptyString("The table or view name."),
        },
      },
      annotations: { readOnlyHint: true },
      _meta: { [MAX_RESULT_SIZE_CHARS]: RESULT_SIZE_CHARS_LIMIT },
    },
    statementClass: "read",
    handler: async (input) => {
      const { executor, database, args, signal, startedAt } =
        input as unknown as DiscoveryToolInput<{
          readonly name: string;
          readonly schema?: string;
        }>;
      return executor.describeObject(withSchema({ database, name: args.name }, args.schema), {
        signal,
        startedAt,
      });
    },
  },
];
