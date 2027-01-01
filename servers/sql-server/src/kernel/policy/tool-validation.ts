import { MAX_RESULT_CHARS } from "../config/defaults.ts";
import { ToolInputError } from "./refusals.ts";

export const REQUIRES_USER_INTERACTION = "anthropic/requiresUserInteraction";
export const MAX_RESULT_SIZE_CHARS = "anthropic/maxResultSizeChars";
export const RESULT_SIZE_CHARS_LIMIT = MAX_RESULT_CHARS;

export const STATEMENT_CLASSES = Object.freeze([
  "read",
  "write",
  "registration",
  "config",
] as const);
export type StatementClass = (typeof STATEMENT_CLASSES)[number];

export interface StringPropertySchema {
  readonly type: "string";
  readonly minLength?: number;
  readonly description?: string;
}

interface IntegerPropertySchema {
  readonly type: "integer";
  readonly minimum: number;
  readonly maximum: number;
  readonly description?: string;
}

interface ArrayPropertySchema {
  readonly type: "array";
  readonly minItems: number;
  readonly maxItems: number;
  readonly items?: { readonly type: string };
  readonly description?: string;
}

export type ToolPropertySchema = StringPropertySchema | IntegerPropertySchema | ArrayPropertySchema;

export interface ToolInputSchema {
  readonly type?: string;
  readonly additionalProperties?: boolean;
  readonly properties?: Readonly<Record<string, ToolPropertySchema>>;
  readonly required?: readonly string[];
}

export interface ToolAnnotations {
  readonly readOnlyHint?: unknown;
  readonly idempotentHint?: unknown;
  readonly destructiveHint?: unknown;
  readonly [key: string]: unknown;
}

export interface ToolDefinition {
  readonly name: string;
  readonly title?: string | undefined;
  readonly description?: string;
  readonly inputSchema: ToolInputSchema;
  readonly annotations?: ToolAnnotations;
  readonly _meta?: Readonly<Record<string, unknown>>;
}

export const nonEmptyString = (description: string): StringPropertySchema => ({
  type: "string",
  minLength: 1,
  description,
});

export const environmentProperty: StringPropertySchema = nonEmptyString(
  "An environment from this registration's allow-list; describe_environments lists them. It may be left out only when the registration serves one environment.",
);

export const databaseProperty: StringPropertySchema = nonEmptyString(
  "A database the environment allows; describe_environments lists its names and patterns. A read that names none runs in the environment's default database; a write must name it when the environment allows more than one.",
);

export const schemaProperty: StringPropertySchema = nonEmptyString("A schema name, such as dbo.");

function checkMutatingAnnotations(
  name: string,
  statementClass: "write" | "config",
  annotations: ToolAnnotations,
  meta: Readonly<Record<string, unknown>> | undefined,
  approvalOptOut: boolean,
): void {
  const what = statementClass === "write" ? "writes" : "changes the config";
  if (Object.is(annotations.readOnlyHint, true) || Object.is(annotations.idempotentHint, true)) {
    throw new TypeError(
      `the tool ${name} ${what}, so its annotations must not declare readOnlyHint or idempotentHint true`,
    );
  }
  if (!Object.is(annotations.destructiveHint, true)) {
    throw new TypeError(
      `the tool ${name} ${what}, so its annotations must declare destructiveHint true`,
    );
  }
  if (
    !Object.is(meta?.[REQUIRES_USER_INTERACTION], true) &&
    !(approvalOptOut && statementClass === "write")
  ) {
    throw new TypeError(
      `the tool ${name} ${what}, so its _meta must set ${REQUIRES_USER_INTERACTION} true`,
    );
  }
}

export function checkAnnotations(
  name: string,
  statementClass: StatementClass,
  definition: ToolDefinition,
  { approvalOptOut }: { readonly approvalOptOut: boolean },
): void {
  const { annotations } = definition;
  if (typeof annotations !== "object" || annotations === null || Array.isArray(annotations)) {
    throw new TypeError(`the tool ${name} declares no annotations object`);
  }
  if (statementClass === "write" || statementClass === "config") {
    checkMutatingAnnotations(name, statementClass, annotations, definition._meta, approvalOptOut);
  } else if (!Object.is(annotations.readOnlyHint, true)) {
    throw new TypeError(
      `the tool ${name} reaches no write, so its annotations must declare readOnlyHint true`,
    );
  }
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

export function withoutApprovalFlag(definition: ToolDefinition): ToolDefinition {
  const { [REQUIRES_USER_INTERACTION]: _flag, ...meta } = definition._meta ?? {};
  const { _meta, ...rest } = definition;
  return Object.keys(meta).length === 0 ? rest : { ...rest, _meta: meta };
}

function checkArgumentValue(key: string, property: ToolPropertySchema, value: unknown): void {
  if (property.type === "integer") {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < property.minimum ||
      value > property.maximum
    ) {
      throw new ToolInputError(
        `${key} must be a non-negative integer no larger than ${property.maximum}`,
      );
    }
    return;
  }
  if (property.type === "array") {
    const valid =
      Array.isArray(value) &&
      value.length >= property.minItems &&
      value.length <= property.maxItems;
    if (!valid || value.some((item) => typeof item !== "string")) {
      throw new ToolInputError(
        `${key} must be a list of ${property.minItems} to ${property.maxItems} strings`,
      );
    }
    return;
  }
  if (typeof value !== "string" || value === "") {
    throw new ToolInputError(`${key} must be a non-empty string`);
  }
}

export function checkArguments(tool: ToolDefinition, args: unknown): Record<string, unknown> {
  const given = args ?? {};
  if (typeof given !== "object" || Array.isArray(given)) {
    throw new ToolInputError("arguments must be an object");
  }
  const record = given as Record<string, unknown>;
  const properties = tool.inputSchema.properties ?? {};
  const required = tool.inputSchema.required ?? [];
  for (const [key, value] of Object.entries(record)) {
    const property = properties[key];
    if (!Object.hasOwn(properties, key) || property === undefined) {
      throw new ToolInputError(`${tool.name} takes no argument named ${key}`);
    }
    checkArgumentValue(key, property, value);
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) {
      throw new ToolInputError(`${tool.name} needs the ${key} argument`);
    }
  }
  return record;
}
