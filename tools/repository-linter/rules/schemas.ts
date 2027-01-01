import { basename, dirname, join } from "node:path/posix";
import { pathToFileURL } from "node:url";

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";

import type { Report } from "../report.ts";
import {
  folderOfTheLinter,
  type HeldFiles,
  house,
  matches,
  readJson,
  readText,
} from "../repository.ts";
import { isSchema, leadsToOtherSchemas } from "../schema-types.ts";
import { isBelowParentFolder } from "../settings.ts";

const schemaOfModules = `${folderOfTheLinter}/schemas/module.schema.json`;

function explain(error: ErrorObject): string {
  const place = error.instancePath === "" ? "It" : `"${error.instancePath.slice(1)}"`;
  if (error.keyword === "required") {
    const name = error.params["missingProperty"];
    const meaning = error.parentSchema?.["properties"]?.[name]?.description;
    return `${place} needs "${name}"${meaning ? `. ${meaning.replace(/\.$/, "")}` : ""}`;
  }
  if (error.keyword === "additionalProperties") {
    return `${place} has a field nobody reads: "${error.params["additionalProperty"]}"`;
  }
  if (error.keyword === "enum") {
    return `${place} must be one of: ${error.params["allowedValues"].join(", ")}`;
  }
  return `${place} ${error.message}`;
}

function parses(root: string, report: Report, path: string): boolean {
  try {
    readJson(root, path);
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    report.refuse(path, `is not valid JSON: ${reason}`, "Correct the file");
    return false;
  }
}

interface Place {
  readonly ajv: Ajv2020;
  readonly root: string;
}

interface Expected {
  readonly path: string;
  readonly schema: object | string;
  readonly name: string;
}

function refuseMisfits({ ajv, root }: Place, expected: Expected, report: Report): void {
  const { path, schema, name } = expected;
  if (!ajv.validate(schema, readJson(root, path))) {
    for (const error of ajv.errors ?? []) {
      report.refuse(path, explain(error), `Follow ${name}`);
    }
  }
}

interface Contract {
  readonly properties?: { readonly format?: { readonly const?: string; readonly enum?: string[] } };
  readonly allOf?: readonly Contract[];
  readonly anyOf?: readonly Contract[];
  readonly oneOf?: readonly Contract[];
}

function formatsOf({ properties, allOf = [], anyOf = [], oneOf = [] }: Contract): string[] {
  const { const: only, enum: several = [] } = properties?.format ?? {};
  const own = only === undefined ? several : [only, ...several];
  return [...own, ...[...allOf, ...anyOf, ...oneOf].flatMap(formatsOf)];
}

function checkFormatName(root: string, schema: string, report: Report): void {
  const name = basename(schema, ".schema.json").replace(/-v\d+$/, "");
  const others = new Set(formatsOf(readJson(root, schema)).filter((format) => format !== name));
  for (const other of others) {
    report.refuse(
      schema,
      `calls its format "${other}", but the file is named for "${name}"`,
      `Use "${name}" as the format, or rename the file`,
    );
  }
}

const isReadForOthers = (path: string): boolean =>
  /^(?:module|package)\.json$/.test(basename(path)) || isSchema(path);

export function checkFormats(held: HeldFiles, report: Report): void {
  const { files, root, selection, settings } = held;
  const isWanted = (path: string): boolean => selection.includes(path) || isReadForOthers(path);
  const readable = files
    .filter((path) => path.endsWith(".json"))
    .filter((path) => path === "package.json" || isBelowParentFolder(settings, path))
    .filter((path) => !isWanted(path) || parses(root, report, path));
  const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: false });
  const place = { ajv, root };
  const schema = readJson(house, schemaOfModules);
  const modules = settings.modules.map((pattern) => `${pattern}/module.json`);
  const manifests = readable.filter((path) => selection.includes(path) && matches(path, modules));
  for (const path of manifests) {
    refuseMisfits(place, { path, schema, name: schemaOfModules }, report);
  }
  checkContracts(place, { ...held, files: readable }, report);
}

const startsOfExamples = (schema: string): string[] => {
  const name = basename(schema, ".schema.json");
  return [`${dirname(schema)}/${name}.`, `${dirname(schema)}/examples/${name}.`];
};

function isContractSelected({ root, selection }: HeldFiles, schema: string): boolean {
  const own = startsOfExamples(schema);
  return (
    selection.includesSome((path) => own.some((start) => path.startsWith(start))) ||
    (selection.includesSome(isSchema) && leadsToOtherSchemas(readText(root, schema)))
  );
}

function checkContracts(place: Place, held: HeldFiles, report: Report): void {
  const { files, settings } = held;
  const { ajv, root } = place;
  const address = (path: string): string => pathToFileURL(join(root, path)).href;
  const contracts = settings.modules.map((pattern) => `${pattern}/schemas/*.schema.json`);
  const schemas = files.filter(
    (path) => matches(path, contracts) && !path.startsWith(`${folderOfTheLinter}/`),
  );
  const selected = schemas.filter((schema) => isContractSelected(held, schema));
  for (const path of selected.length > 0 ? schemas : []) {
    ajv.addSchema({ ...readJson(root, path), $id: address(path) });
  }
  for (const schema of selected) {
    checkFormatName(root, schema, report);
    const starts = startsOfExamples(schema);
    const examples = files.filter(
      (path) => starts.some((start) => path.startsWith(start)) && path.endsWith("example.json"),
    );
    if (examples.length === 0) {
      report.refuse(
        schema,
        "has no example",
        `Add ${starts.at(-1)}example.json, and use it in the tests of every piece`,
      );
    }
    for (const example of examples) {
      refuseMisfits(place, { path: example, schema: address(schema), name: schema }, report);
    }
  }
}
