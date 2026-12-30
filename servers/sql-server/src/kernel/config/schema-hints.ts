import { compareCodeUnits } from "../policy/values.mjs";

export interface JsonSchemaObject {
  readonly $schema?: string;
  readonly $id?: string;
  readonly title?: string;
  readonly description?: string;
  readonly type?: string;
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, JsonSchemaNode>>;
  readonly additionalProperties?: JsonSchemaNode;
  readonly propertyNames?: JsonSchemaNode;
  readonly minProperties?: number;
  readonly items?: JsonSchemaNode;
  readonly minItems?: number;
  readonly uniqueItems?: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly oneOf?: readonly JsonSchemaNode[];
  readonly $ref?: string;
  readonly $defs?: Readonly<Record<string, JsonSchemaNode>>;
}

export type JsonSchemaNode = boolean | JsonSchemaObject;

export interface SchemaContext {
  readonly root: JsonSchemaNode;
  readonly places: Map<string, Set<string>>;
}

const ANNOTATIONS = new Set(["$schema", "$id", "title", "description"]);
const KEYWORDS = new Set([
  "type",
  "const",
  "enum",
  "required",
  "properties",
  "additionalProperties",
  "propertyNames",
  "minProperties",
  "items",
  "minItems",
  "uniqueItems",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "oneOf",
  "$ref",
  "$defs",
]);

function checkNestedKeyword(key: string, sub: unknown, at: string): void {
  if (key === "properties" || key === "$defs") {
    for (const [name, child] of Object.entries(sub as Record<string, unknown>)) {
      checkKeywords(child, `${at}/${key}/${name}`);
    }
  } else if (key === "oneOf") {
    const branches = sub as readonly unknown[];
    for (let i = 0; i < branches.length; i += 1) {
      checkKeywords(branches[i], `${at}/oneOf/${i}`);
    }
  } else if (["additionalProperties", "propertyNames", "items"].includes(key)) {
    checkKeywords(sub, `${at}/${key}`);
  }
}

export function checkKeywords(schema: unknown, at: string): asserts schema is JsonSchemaNode {
  if (typeof schema === "boolean") {
    return;
  }
  if (typeof schema !== "object" || schema === null) {
    throw new Error(`schema at ${at} is not an object or boolean`);
  }
  for (const [key, sub] of Object.entries(schema)) {
    if (ANNOTATIONS.has(key)) {
      continue;
    }
    if (!KEYWORDS.has(key)) {
      throw new Error(`schema keyword ${key} at ${at} is not supported`);
    }
    checkNestedKeyword(key, sub, at);
  }
}

export function resolveRef(root: JsonSchemaNode, ref: string): JsonSchemaNode {
  if (!ref.startsWith("#/")) {
    throw new Error(`only local $ref is supported: ${ref}`);
  }
  let node: unknown = root;
  for (const part of ref.slice(2).split("/")) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    node =
      typeof node === "object" && node !== null
        ? (node as Record<string, unknown>)[key]
        : undefined;
  }
  if (node === undefined) {
    throw new Error(`unresolved $ref ${ref}`);
  }
  return node as JsonSchemaNode;
}

export function indexPlaces(
  root: JsonSchemaNode,
  schema: JsonSchemaNode,
  at: readonly string[],
  refs: ReadonlySet<string>,
  places: Map<string, Set<string>>,
): void {
  if (typeof schema !== "object" || schema === null) {
    return;
  }
  if (schema.$ref && !refs.has(schema.$ref)) {
    indexPlaces(root, resolveRef(root, schema.$ref), at, new Set([...refs, schema.$ref]), places);
  }
  for (const [name, child] of Object.entries(schema.properties ?? {})) {
    const place = at.join(".");
    let set = places.get(name);
    if (set === undefined) {
      set = new Set<string>();
      places.set(name, set);
    }
    set.add(place);
    indexPlaces(root, child, [...at, name], refs, places);
  }
  if (typeof schema.additionalProperties === "object") {
    indexPlaces(root, schema.additionalProperties, [...at, "<name>"], refs, places);
  }
  if (schema.items !== undefined) {
    indexPlaces(root, schema.items, at, refs, places);
  }
  for (const child of schema.oneOf ?? []) {
    indexPlaces(root, child, at, refs, places);
  }
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j] ?? 0;
      const left = row[j - 1] ?? 0;
      const diag = previous[j - 1] ?? 0;
      row[j] = Math.min(above + 1, left + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

export function closest(text: string, candidates: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const d = text.toLowerCase() === candidate.toLowerCase() ? 0 : distance(text, candidate);
    if (d < bestDistance) {
      [best, bestDistance] = [candidate, d];
    }
  }
  if (best === undefined) {
    return undefined;
  }
  return bestDistance <= Math.max(2, Math.floor(best.length / 3)) ? best : undefined;
}

function list(items: readonly string[]): string {
  return items.length === 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} or ${items.at(-1) ?? ""}`;
}

export function unknownPropertyHint(
  context: SchemaContext,
  schema: JsonSchemaObject,
  key: string,
): string {
  const places = [...(context.places.get(key) ?? [])].sort(compareCodeUnits);
  if (places.length) {
    return places.includes("")
      ? "; it belongs at the top level"
      : `; it belongs under ${list(places)}`;
  }
  const near = closest(key, Object.keys(schema.properties ?? {}));
  return near === undefined ? "" : `; did you mean ${near}?`;
}
