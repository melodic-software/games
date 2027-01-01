import {
  checkKeywords,
  closest,
  indexPlaces,
  type JsonSchemaNode,
  type JsonSchemaObject,
  resolveRef,
  type SchemaContext,
  unknownPropertyHint,
} from "./schema-hints.ts";

export function compileSchema(root: unknown): (value: unknown) => string[] {
  checkKeywords(root, "#");
  const places = new Map<string, Set<string>>();
  indexPlaces(root, root, [], new Set(), places);
  return (value: unknown): string[] => {
    const errors: string[] = [];
    validate({ root, places }, root, value, "", errors);
    return errors;
  };
}

function typeOf(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (Number.isInteger(value)) {
    return "integer";
  }
  return typeof value;
}

function typeMatches(expected: string, value: unknown): boolean {
  const actual = typeOf(value);
  return actual === expected || (expected === "number" && actual === "integer");
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validateEnum(
  schema: JsonSchemaObject,
  value: unknown,
  at: string,
  errors: string[],
): void {
  if (!schema.enum || schema.enum.some((v) => equal(v, value))) {
    return;
  }
  const near =
    typeof value === "string"
      ? closest(
          value,
          schema.enum.filter((v): v is string => typeof v === "string"),
        )
      : undefined;
  const hint = near === undefined ? "" : `; the closest is ${JSON.stringify(near)}`;
  errors.push(
    `${at}: must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}${hint}`,
  );
}

function validateString(
  schema: JsonSchemaObject,
  value: string,
  at: string,
  errors: string[],
): void {
  const length = [...value].length;
  if (schema.minLength !== undefined && length < schema.minLength) {
    errors.push(`${at}: must be at least ${schema.minLength} characters`);
  }
  if (schema.maxLength !== undefined && length > schema.maxLength) {
    errors.push(`${at}: must be at most ${schema.maxLength} characters`);
  }
  if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) {
    errors.push(`${at}: must match ${schema.pattern}`);
  }
}

function validateNumber(
  schema: JsonSchemaObject,
  value: number,
  at: string,
  errors: string[],
): void {
  if (schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${at}: must be >= ${schema.minimum}`);
  }
  if (schema.maximum !== undefined && value > schema.maximum) {
    errors.push(`${at}: must be <= ${schema.maximum}`);
  }
}

function validateArray(
  context: SchemaContext,
  schema: JsonSchemaObject,
  value: readonly unknown[],
  path: string,
  errors: string[],
): void {
  const at = path || "/";
  if (schema.minItems !== undefined && value.length < schema.minItems) {
    errors.push(`${at}: must hold at least ${schema.minItems} item(s)`);
  }
  if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
    errors.push(`${at}: items must be unique`);
  }
  if (schema.items !== undefined) {
    for (let i = 0; i < value.length; i += 1) {
      validate(context, schema.items, value[i], `${path}/${i}`, errors);
    }
  }
}

function validateOneOf(
  context: SchemaContext,
  schema: JsonSchemaObject,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (!schema.oneOf) {
    return;
  }
  const passing = schema.oneOf.filter((sub) => {
    const subErrors: string[] = [];
    validate(context, sub, value, path, subErrors);
    return subErrors.length === 0;
  });
  if (passing.length !== 1) {
    errors.push(`${path || "/"}: must match exactly one allowed shape`);
  }
}

function validate(
  context: SchemaContext,
  schema: JsonSchemaNode,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (schema === true) {
    return;
  }
  const at = path || "/";
  if (schema === false) {
    errors.push(`${at}: not allowed`);
    return;
  }
  if (schema.$ref) {
    validate(context, resolveRef(context.root, schema.$ref), value, path, errors);
  }
  if (schema.type && !typeMatches(schema.type, value)) {
    errors.push(`${at}: must be ${schema.type}`);
    return;
  }
  if ("const" in schema && !equal(schema.const, value)) {
    errors.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  }
  validateEnum(schema, value, at, errors);
  if (typeof value === "string") {
    validateString(schema, value, at, errors);
  }
  if (typeof value === "number") {
    validateNumber(schema, value, at, errors);
  }
  if (Array.isArray(value)) {
    validateArray(context, schema, value, path, errors);
  }
  if (typeOf(value) === "object") {
    validateObject(context, schema, value as Record<string, unknown>, path, errors);
  }
  validateOneOf(context, schema, value, path, errors);
}

function validateObjectEntry(
  context: SchemaContext,
  schema: JsonSchemaObject,
  [key, propValue]: readonly [string, unknown],
  path: string,
  errors: string[],
): void {
  const child = `${path}/${key}`;
  if (schema.propertyNames) {
    const nameErrors: string[] = [];
    validate(context, schema.propertyNames, key, child, nameErrors);
    if (nameErrors.length) {
      errors.push(`${child}: property name is not allowed`);
    }
  }
  if (schema.properties && Object.hasOwn(schema.properties, key)) {
    const propertySchema = schema.properties[key];
    if (propertySchema !== undefined) {
      validate(context, propertySchema, propValue, child, errors);
    }
  } else if (schema.additionalProperties === false) {
    errors.push(`${child}: unknown property${unknownPropertyHint(context, schema, key)}`);
  } else if (schema.additionalProperties !== undefined) {
    validate(context, schema.additionalProperties, propValue, child, errors);
  }
}

function validateObject(
  context: SchemaContext,
  schema: JsonSchemaObject,
  value: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  const at = path || "/";
  const keys = Object.keys(value);
  if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
    errors.push(
      `${at}: must hold at least ${schema.minProperties} entr${schema.minProperties === 1 ? "y" : "ies"}`,
    );
  }
  for (const name of schema.required ?? []) {
    if (!Object.hasOwn(value, name)) {
      errors.push(`${at}: missing required property ${name}`);
    }
  }
  for (const key of keys) {
    validateObjectEntry(context, schema, [key, value[key]], path, errors);
  }
}
