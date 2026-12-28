import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";

import type { Report } from "../report.ts";
import { house, matches, readJson } from "../repository.ts";

const formats = [
  {
    files: [
      "games/*/game.json",
      "experiments/*/game.json",
      "tools/repository-checks/create-game/templates/*/game.json",
    ],
    schema: "games/game.schema.json",
  },
  {
    files: ["experiments/*/experiment.json"],
    schema: "experiments/experiment.schema.json",
  },
  {
    files: ["{libraries,tools}/*/module.json"],
    schema: "tools/repository-checks/schemas/module.schema.json",
  },
  {
    files: ["tools/repository-checks/engines/*/engine.json"],
    schema: "tools/repository-checks/engines/engine.schema.json",
  },
];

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

/** Every format a document of this contract may name. A part inside it may have its own. */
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

/** Runs before the repository is read, because every other check trusts these files. */
export function checkFormats(files: string[], root: string, report: Report): void {
  const readable = files
    .filter((path) => /^(experiments|games|libraries|tools)\/.*\.json$/.test(path))
    .filter((path) => parses(root, report, path));
  const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: false });
  const place = { ajv, root };
  for (const { files: patterns, schema: name } of formats) {
    const schema = readJson(house, name);
    for (const path of readable.filter((file) => matches(file, patterns))) {
      refuseMisfits(place, { path, schema, name }, report);
    }
  }
  checkContracts(place, readable, report);
}

function checkContracts(place: Place, files: string[], report: Report): void {
  const { ajv, root } = place;
  const address = (path: string): string => pathToFileURL(join(root, path)).href;
  const schemas = files.filter((path) =>
    matches(path, ["{libraries,tools}/!(repository-checks)/schemas/*.schema.json"]),
  );
  for (const path of schemas) {
    ajv.addSchema({ ...readJson(root, path), $id: address(path) });
  }
  for (const schema of schemas) {
    checkFormatName(root, schema, report);
    const name = basename(schema, ".schema.json");
    const beside = `${dirname(schema)}/${name}.`;
    const below = `${dirname(schema)}/examples/${name}.`;
    const examples = files.filter(
      (path) =>
        (path.startsWith(beside) || path.startsWith(below)) && path.endsWith("example.json"),
    );
    if (examples.length === 0) {
      report.refuse(
        schema,
        "has no example",
        `Add ${below}example.json, and use it in the tests of every piece`,
      );
    }
    for (const example of examples) {
      refuseMisfits(place, { path: example, schema: address(schema), name: schema }, report);
    }
  }
}
