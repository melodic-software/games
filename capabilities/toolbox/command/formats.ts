import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import $RefParser from "@apidevtools/json-schema-ref-parser";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { DataValidationCxt, FuncKeywordDefinition } from "ajv/dist/types/index.js";

import { describeErrors } from "./describe-errors.ts";
import { refuse } from "./refuse.ts";

// biome-ignore lint/suspicious/noExplicitAny: a JSON Schema may hold anything
export type Schema = Record<string, any>;
export type Document = { format: string; version: number };
export type Formats = Awaited<ReturnType<typeof openFormats>>;

/** A capability may be a link to a folder in another repository, and Node skips links unless told. */
export const findIn = (root: string, pattern: string): string[] =>
  globSync(pattern, { cwd: root, followSymlinks: true })
    .sort((one, other) => one.localeCompare(other, "en"))
    .map((path) => join(root, path));

/** Takes lunch.json#/basket apart into the file and the JSON Pointer to a part of it. The # of a folder, such as C#/, starts no part. */
function placeOf(text: string): { file: string; pointer?: string } {
  let start = text.indexOf("#/");
  while (start >= 0 && existsSync(text.slice(0, start + 1))) {
    start = text.indexOf("#/", start + 1);
  }
  return start < 0
    ? { file: resolve(text) }
    : { file: resolve(text.slice(0, start)), pointer: text.slice(start + 2) };
}

/** Follows a JSON Pointer. An empty word counts, because a name in JSON may be empty. */
const partOf = (whole: unknown, pointer: string): unknown =>
  pointer
    .split("/")
    .map((word) => word.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce(
      (part, word) =>
        Object.hasOwn(part ?? {}, word) ? (part as Record<string, unknown>)[word] : undefined,
      whole,
    );

/** The toolbox brings its own formats, so a repository without a copy of it can still have settings. */
const own = findIn(join(import.meta.dirname, "../contract"), "*.schema.json");

/** Never the web. A contract that contains itself is refused, because it cannot be written out in full. */
const onlyFiles = { resolve: { http: false }, dereference: { circular: false } } as const;

type Replacement = (text: string) => unknown;

/** A keyword that replaces the text it sits on. */
export const replacing = (
  keyword: string,
  metaSchema: Schema,
  replacementFor: (word: string) => Replacement,
): FuncKeywordDefinition => ({
  keyword,
  type: "string",
  metaSchema,
  modifying: true,
  compile: (word: string) => {
    const replacement = replacementFor(word);
    return (text: string, at?: DataValidationCxt) => {
      if (at) {
        at.parentData[at.parentDataProperty] = replacement(text);
      }
      return true;
    };
  },
});

/**
 * A format is any contract that fixes its own name and version. Compiling a contract is the slow part, so
 * without checksEach it waits until somebody needs the format.
 */
export async function openFormats(root: string, { checksEach }: { checksEach: boolean }) {
  const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true, verbose: true });
  /** What happens to every text that the contract marks with "path": true. */
  let movePath = (path: string): string => path;
  ajv.addKeyword(replacing("path", { const: true }, () => (path) => movePath(path)));

  const schemas = new Map<string, Schema>();
  const problems: string[] = [];
  const found = findIn(root, "{capabilities,experiments}/*/contract/*.schema.json");
  for (const path of [...found, ...own]) {
    try {
      const schema: Schema = await $RefParser.dereference(path, onlyFiles);
      const { format, version } = schema["properties"] ?? {};
      const name = `${format?.const}/${version?.const}`;
      const isKnown = schemas.has(name);
      if (isKnown && !own.includes(path)) {
        refuse(`Another contract already describes ${name}.`);
      }
      if (format?.const && version?.const && !isKnown) {
        if (checksEach) {
          ajv.compile(schema);
        }
        schemas.set(name, schema);
      }
    } catch (error) {
      problems.push(`Left out ${path}: ${(error as Error).message}`);
    }
  }

  function schemaOf(name: string): Schema {
    const schema =
      schemas.get(name) ??
      refuse(`No contract describes ${name}. Known: ${[...schemas.keys()].join(", ")}.`);
    try {
      ajv.compile(schema);
    } catch (error) {
      refuse(`The contract of ${name} is wrong: ${(error as Error).message}`);
    }
    return schema;
  }

  function check(document: Document | undefined, name: string, source: string): void {
    const found = `${document?.format}/${document?.version}`;
    if (found !== name) {
      refuse(`${source} is ${found}, but ${name} is needed.`);
    }
    if (!ajv.validate(schemaOf(name), document)) {
      refuse(`${source} is not valid ${name}: ${describeErrors(ajv.errors, "file")}.`);
    }
  }

  function withPaths(document: Document, name: string, move: (path: string) => string): Document {
    const moved = structuredClone(document);
    movePath = move;
    try {
      ajv.validate(schemaOf(name), moved);
    } finally {
      movePath = (path) => path;
    }
    return moved;
  }

  /** The other direction of open: paths are written from the folder the file will be in. */
  function forFile(document: Document, name: string, file: string): Document {
    const folder = dirname(file);
    return withPaths(document, name, (path) => (isAbsolute(path) ? relative(folder, path) : path));
  }

  function open(path: string, name: string): Document {
    const { file, pointer } = placeOf(path);
    try {
      const whole: unknown = JSON.parse(readFileSync(file, "utf8"));
      const document = (pointer === undefined ? whole : partOf(whole, pointer)) as Document;
      check(document, name, path);
      return withPaths(document, name, (path) => resolve(dirname(file), path));
    } catch (error) {
      return refuse(`Could not read ${name}. ${(error as Error).message}`);
    }
  }

  function formatOf(file: string): string {
    try {
      const { format, version }: Document = JSON.parse(readFileSync(file, "utf8"));
      return `${format}/${version}`;
    } catch (error) {
      return refuse(`Could not read ${file}. ${(error as Error).message}`);
    }
  }

  /** A path as given, or one that another file holds: pick.json#/picked/0/file. */
  function pathAt(text: string): string {
    const { file, pointer } = placeOf(text);
    if (pointer === undefined) {
      return file;
    }
    const path = partOf(open(file, formatOf(file)), pointer);
    return typeof path === "string" ? path : refuse(`${text} is not a path.`);
  }

  return { problems, schemaOf, check, open, pathAt, forFile };
}
