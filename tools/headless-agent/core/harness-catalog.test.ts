import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  BUILTIN_HARNESS_IDS,
  createBuiltinCatalog,
  parseHarnessDescriptor,
} from "./harness-catalog.ts";
import { parseTrustedPolicy } from "./trusted-policy.ts";

interface JsonSchema {
  readonly type?: string;
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly pattern?: string;
  readonly not?: JsonSchema;
  readonly minLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minItems?: number;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | JsonSchema;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly propertyNames?: JsonSchema;
  readonly items?: JsonSchema;
  readonly if?: JsonSchema;
  readonly then?: JsonSchema;
}

function matchesSchemaType(type: string, value: unknown): boolean {
  if (type === "object") {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  if (type === "array") {
    return Array.isArray(value);
  }
  if (type === "integer") {
    return typeof value === "number" && Number.isInteger(value);
  }
  return typeof value === type;
}

function validateStringBounds(schema: JsonSchema, value: string): boolean {
  const minOk = schema.minLength === undefined || value.length >= schema.minLength;
  const patOk = schema.pattern === undefined || new RegExp(schema.pattern).test(value);
  return minOk && patOk;
}

function validateNumberBounds(schema: JsonSchema, value: number): boolean {
  const minOk = schema.minimum === undefined || value >= schema.minimum;
  const maxOk = schema.maximum === undefined || value <= schema.maximum;
  return minOk && maxOk;
}

function validateScalarConstraints(schema: JsonSchema, value: unknown): boolean {
  if (schema.type !== undefined && !matchesSchemaType(schema.type, value)) {
    return false;
  }
  if (schema.const !== undefined && value !== schema.const) {
    return false;
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return false;
  }
  if (schema.not !== undefined && validateJsonSchema(schema.not, value)) {
    return false;
  }
  if (typeof value === "string") {
    return validateStringBounds(schema, value);
  }
  if (typeof value === "number") {
    return validateNumberBounds(schema, value);
  }
  return true;
}

function validateObjectProperty(schema: JsonSchema, key: string, value: unknown): boolean {
  if (schema.propertyNames !== undefined && !validateJsonSchema(schema.propertyNames, key)) {
    return false;
  }
  const propSchema = schema.properties?.[key];
  if (propSchema !== undefined) {
    return validateJsonSchema(propSchema, value);
  }
  if (schema.additionalProperties === false) {
    return false;
  }
  if (typeof schema.additionalProperties === "object") {
    return validateJsonSchema(schema.additionalProperties, value);
  }
  return true;
}

function validateObjectConstraints(schema: JsonSchema, obj: Record<string, unknown>): boolean {
  const hasRequired = (schema.required ?? []).every((key) => Object.hasOwn(obj, key));
  if (!hasRequired) {
    return false;
  }
  return Object.getOwnPropertyNames(obj).every((key) =>
    validateObjectProperty(schema, key, obj[key]),
  );
}

function validateArrayConstraints(schema: JsonSchema, items: readonly unknown[]): boolean {
  if (schema.minItems !== undefined && items.length < schema.minItems) {
    return false;
  }
  const itemSchema = schema.items;
  return itemSchema === undefined || items.every((item) => validateJsonSchema(itemSchema, item));
}

function validateJsonSchema(schema: JsonSchema, value: unknown): boolean {
  if (!validateScalarConstraints(schema, value)) {
    return false;
  }
  if (Array.isArray(value) && !validateArrayConstraints(schema, value)) {
    return false;
  }
  if (
    matchesSchemaType("object", value) &&
    !validateObjectConstraints(schema, value as Record<string, unknown>)
  ) {
    return false;
  }
  if (
    schema.if !== undefined &&
    schema.then !== undefined &&
    validateJsonSchema(schema.if, value)
  ) {
    return validateJsonSchema(schema.then, value);
  }
  return true;
}

function parserAccepts(parse: (raw: unknown) => unknown, doc: unknown): boolean {
  try {
    parse(doc);
    return true;
  } catch {
    return false;
  }
}

test("builtin catalog loads all four harnesses and matches harness schema example", () => {
  const catalog = createBuiltinCatalog();
  const ids = catalog.list().map((item) => item.id);
  assert.deepEqual(ids, [...BUILTIN_HARNESS_IDS]);

  for (const descriptor of catalog.list()) {
    assert.ok(descriptor.installHint.startsWith("Install: "));
    assert.ok(descriptor.meteredApiEnvVars.length >= 1);
    assert.equal(descriptor.authModeDescription.includes("$"), false);
  }

  const examplePath = join(import.meta.dirname, "../schemas/examples/harness.example.json");
  const parsedExample = parseHarnessDescriptor(JSON.parse(readFileSync(examplePath, "utf8")));
  assert.deepEqual(parsedExample, catalog.get("codex"));
});

test("harness.schema.json and parseHarnessDescriptor agree on every valid and invalid document", () => {
  const schemaPath = join(import.meta.dirname, "../schemas/harness.schema.json");
  const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as JsonSchema;
  const catalog = createBuiltinCatalog();
  const codex = catalog.get("codex");
  assert.ok(codex !== undefined);

  const cases: readonly {
    readonly label: string;
    readonly doc: unknown;
    readonly valid: boolean;
  }[] = [
    ...catalog.list().map((item) => ({ label: `builtin:${item.id}`, doc: item, valid: true })),
    {
      label: "flag delivery with promptFlag",
      doc: { ...codex, promptDelivery: "flag", promptFlag: "-p" },
      valid: true,
    },
    {
      label: "flag delivery missing promptFlag",
      doc: { ...codex, promptDelivery: "flag" },
      valid: false,
    },
    { label: "binary dot", doc: { ...codex, binary: "." }, valid: false },
    { label: "binary dotdot", doc: { ...codex, binary: ".." }, valid: false },
    {
      label: "binary with path separator",
      doc: { ...codex, binary: "/usr/bin/codex" },
      valid: false,
    },
    {
      label: "installHint missing prefix",
      doc: { ...codex, installHint: "brew install codex" },
      valid: false,
    },
    {
      label: "lowercase metered env var",
      doc: { ...codex, meteredApiEnvVars: ["lowercase_var"] },
      valid: false,
    },
    {
      label: "lowercase subscription env var",
      doc: { ...codex, subscriptionAuthEnvVars: ["bad_var"] },
      valid: false,
    },
    {
      label: "control char in headlessArgs",
      doc: { ...codex, headlessArgs: ["exec\x00bad"] },
      valid: false,
    },
    {
      label: "unknown extra property",
      doc: { ...codex, extraField: true },
      valid: false,
    },
    {
      label: "malformed minVersion",
      doc: { ...codex, minVersion: "v1.2" },
      valid: false,
    },
    {
      label: "valid minVersion",
      doc: { ...codex, minVersion: "0.39.1" },
      valid: true,
    },
    {
      label: "invalid isolationSettingsFile envVar",
      doc: {
        ...codex,
        isolationSettingsFile: { envVar: "bad_var", content: {} },
      },
      valid: false,
    },
    {
      label: "empty versionArgs item",
      doc: { ...codex, versionArgs: [""] },
      valid: false,
    },
    {
      label: "valid workspaceIsolationUnverified boolean",
      doc: { ...codex, workspaceIsolationUnverified: true },
      valid: true,
    },
    {
      label: "invalid workspaceIsolationUnverified string",
      doc: { ...codex, workspaceIsolationUnverified: "yes" },
      valid: false,
    },
  ];

  for (const item of cases) {
    assert.equal(
      validateJsonSchema(schema, item.doc),
      item.valid,
      `schema mismatch for "${item.label}"`,
    );
    assert.equal(
      parserAccepts(parseHarnessDescriptor, item.doc),
      item.valid,
      `parser mismatch for "${item.label}"`,
    );
  }
});

test("headless-agent-policy.schema.json and parseTrustedPolicy agree on every valid and invalid document", () => {
  const schemaPath = join(import.meta.dirname, "../schemas/headless-agent-policy.schema.json");
  const examplePath = join(
    import.meta.dirname,
    "../schemas/examples/headless-agent-policy.example.json",
  );
  const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as JsonSchema;
  const example = JSON.parse(readFileSync(examplePath, "utf8")) as unknown;

  const cases: readonly {
    readonly label: string;
    readonly doc: unknown;
    readonly valid: boolean;
  }[] = [
    { label: "example policy", doc: example, valid: true },
    { label: "empty policy defaults all keys", doc: {}, valid: true },
    {
      label: "partial policy",
      doc: { defaultHarness: "claude", defaultTimeoutSeconds: 120 },
      valid: true,
    },
    {
      label: "unsandboxed with allowUnsandboxed=true",
      doc: { defaultSandbox: "unsandboxed", allowUnsandboxed: true },
      valid: true,
    },
    {
      label: "unsandboxed with allowUnsandboxed=false",
      doc: { defaultSandbox: "unsandboxed", allowUnsandboxed: false },
      valid: false,
    },
    {
      label: "unsandboxed omitting allowUnsandboxed",
      doc: { defaultSandbox: "unsandboxed" },
      valid: false,
    },
    { label: "unknown policy key", doc: { unknownField: 1 }, valid: false },
    {
      label: "bad binaryOverrides key",
      doc: { binaryOverrides: { BAD_ID: "/usr/bin/x" } },
      valid: false,
    },
    {
      label: "whitespace-only binaryOverrides value",
      doc: { binaryOverrides: { codex: "   " } },
      valid: false,
    },
    {
      label: "invalid defaultSandbox type",
      doc: { defaultSandbox: ["read-only"] },
      valid: false,
    },
    {
      label: "out-of-range maxOutputBytes",
      doc: { maxOutputBytes: 128 },
      valid: false,
    },
  ];

  for (const item of cases) {
    assert.equal(
      validateJsonSchema(schema, item.doc),
      item.valid,
      `policy schema mismatch for "${item.label}"`,
    );
    assert.equal(
      parserAccepts(parseTrustedPolicy, item.doc),
      item.valid,
      `policy parser mismatch for "${item.label}"`,
    );
  }
});
