import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";

import type { Report } from "../report.ts";
import { house, matches, type Repository, readJson } from "../repository.ts";

const formats = [
  {
    files: [
      "games/*/game.json",
      "experiments/*/game.json",
      "architecture/engines/*/starter/game.json",
    ],
    schema: "games/game.schema.json",
  },
  {
    files: ["experiments/*/experiment.json"],
    schema: "experiments/experiment.schema.json",
  },
  {
    files: ["capabilities/*/capability.json"],
    schema: "capabilities/capability.schema.json",
  },
  {
    files: ["architecture/engines/*/engine.json"],
    schema: "architecture/engines/engine.schema.json",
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

function parses(repository: Repository, report: Report, path: string): boolean {
  try {
    readJson(repository.root, path);
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    report.refuse(path, `is not valid JSON: ${reason}`, "Correct the file");
    return false;
  }
}

/** Runs before the repository is read, because every other check trusts these files. */
export function checkFormats(files: string[], root: string, report: Report): void {
  const repository = { root, files } as Repository;
  const readable = new Set(
    files
      .filter((path) => /^(architecture|capabilities|experiments|games)\/.*\.json$/.test(path))
      .filter((path) => parses(repository, report, path)),
  );
  const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: false });
  const follow = (path: string, schema: object, name: string): void => {
    if (!ajv.validate(schema, readJson(root, path))) {
      for (const error of ajv.errors ?? []) {
        report.refuse(path, explain(error), `Follow ${name}`);
      }
    }
  };
  for (const { files: patterns, schema } of formats) {
    const document = readJson(house, schema);
    for (const path of files.filter((file) => readable.has(file) && matches(file, patterns))) {
      follow(path, document, schema);
    }
  }
  checkContracts(
    files.filter((path) => readable.has(path)),
    root,
    report,
  );
}

function checkContracts(files: string[], root: string, report: Report): void {
  const address = (path: string): string => pathToFileURL(join(root, path)).href;
  const schemas = files.filter((path) => matches(path, ["capabilities/*/contract/*.schema.json"]));
  const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: false });
  for (const path of schemas) {
    ajv.addSchema({ ...readJson(root, path), $id: address(path) });
  }
  for (const schema of schemas) {
    const stem = schema.replace(".schema.json", "");
    const examples = files.filter(
      (path) => path.startsWith(`${stem}.`) && path.endsWith("example.json"),
    );
    if (examples.length === 0) {
      report.refuse(
        schema,
        "has no example",
        `Add ${stem}.example.json, and use it in the tests of every piece`,
      );
    }
    for (const example of examples) {
      if (!ajv.validate(address(schema), readJson(root, example))) {
        for (const error of ajv.errors ?? []) {
          report.refuse(example, explain(error), `Follow ${schema}`);
        }
      }
    }
  }
}
