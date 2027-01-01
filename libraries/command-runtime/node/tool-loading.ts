import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { Ajv2020 } from "ajv/dist/2020.js";

import { adaptersAt } from "./adapters.ts";
import { refuse } from "./command-error.ts";
import { describeErrors } from "./describe-errors.ts";
import { type Formats, replacing, type Schema } from "./schema-validation.ts";
import { readCard } from "./tool-card.ts";

export type Given = Record<string, unknown>;

export interface Argument {
  readonly type: string;
  readonly description?: string;
  readonly default?: unknown;
  readonly enum?: readonly string[];
  readonly items?: Argument;
}

export interface Takes {
  readonly type: "object";
  readonly required?: readonly string[];
  readonly properties: Readonly<Record<string, Argument>>;
  readonly $defs?: Schema;
}

export interface Tool {
  readonly name: string;
  readonly summary: string;
  readonly writes: string;
  readonly takes: Takes;
  readonly shellOnly: boolean;
  readonly shellOnlyArguments: readonly string[];
}

export interface Program {
  readonly name: string;
  readonly summary: string;
  readonly start: readonly string[];
}

export interface FoundTool extends Tool {
  readonly path: string;
  readonly prepare: (given: Given) => void;
  readonly settings: readonly string[];
  readonly saysNo: (answer: Record<string, unknown>) => boolean;
}

const everyToolTakes = {
  game: { type: "string", description: "Folder of the game whose settings.json counts." },
  saveTo: { type: "string", description: "Save the answer here, and answer with the path only." },
};

export const doorOptions = { help: { type: "boolean" }, json: { type: "boolean" } } as const;

const formatNames = { type: ["string", "array"], items: { type: "string" }, minItems: 1 } as const;

function withoutOurKeywords(schema: Schema, folder: string): Takes {
  return JSON.parse(JSON.stringify(schema), (_key, node) => {
    const { reads, adapters, path, shellOnly, ...rest } = node ?? {};
    if (typeof reads === "string" || Array.isArray(reads)) {
      const formats = [reads].flat().join(" or ");
      const description = [rest.description, `Path of a ${formats} file.`]
        .filter(Boolean)
        .join(" ");
      return { ...rest, type: "string", description };
    }
    if (typeof adapters === "string") {
      return { ...rest, type: "string", enum: adaptersAt(folder, adapters).names };
    }
    return typeof (path ?? shellOnly) === "boolean" ? rest : node;
  });
}

export function openChecker(formats: Formats) {
  const ajv = new Ajv2020({ strictTypes: false, useDefaults: true, verbose: true });
  let folder = "";
  ajv.addKeyword({ keyword: "shellOnly", metaSchema: { const: true } });
  ajv.addKeyword(
    replacing("reads", formatNames, (wanted: string | readonly string[]) => {
      const names = [wanted].flat();
      names.forEach(formats.schemaOf);
      return (path) => formats.open(path, ...names);
    }),
  );
  ajv.addKeyword(replacing("path", { const: true }, () => formats.pathAt));
  ajv.addKeyword({
    ...replacing("adapters", { type: "string" }, (home) => {
      const { names, load } = adaptersAt(folder, home);
      if (names.length === 0) {
        refuse(`There is no adapter in ${home}.`);
      }
      return (name) =>
        names.includes(name)
          ? load(name)
          : refuse(`There is no "${name}" here. Choose from: ${names.join(", ")}.`);
    }),
    type: [],
  });
  return (schema: Schema, home: string): FoundTool["prepare"] => {
    folder = home;
    const isRight = ajv.compile(schema);
    return (given) => {
      if (!isRight(given)) {
        refuse(`Wrong arguments: ${describeErrors(isRight.errors, "arguments")}.`);
      }
    };
  };
}

const plain = new Ajv2020({ strictTypes: false, verbose: true });

const checkProgram = plain.compile<Omit<Program, "name">>(
  JSON.parse(readFileSync(join(import.meta.dirname, "../schemas/program.schema.json"), "utf8")),
);

function checkDefaults({ $defs = {}, properties }: Takes): void {
  const defaults = Object.fromEntries(
    Object.entries(properties)
      .filter(([, schema]) => schema.default !== undefined)
      .map(([name, schema]) => [name, schema.default]),
  );
  if (!plain.validate({ $defs, properties }, defaults)) {
    refuse(`Wrong default: ${describeErrors(plain.errors, "defaults")}.`);
  }
}

export function readTool(
  path: string,
  formats: Formats,
  checker: ReturnType<typeof openChecker>,
): FoundTool {
  const card = readCard(path);
  formats.schemaOf(card.writes);
  const name = basename(path, ".tool.json");
  const parts = [card.input.properties, card.settings ?? {}, everyToolTakes];
  const names = parts.flatMap((part) => Object.keys(part));
  const taken = [...names, ...Object.keys(doorOptions)];
  const twice = taken.find((word, index) => taken.indexOf(word) !== index);
  if (twice) {
    refuse(`"${twice}" is named twice, or is an argument that every tool has.`);
  }
  const unknown = card.input.required?.find((word) => !names.includes(word));
  if (unknown) {
    refuse(`"${unknown}" is required, but no argument has that name.`);
  }
  const properties = Object.assign({}, ...parts);
  const schema = { ...card.input, additionalProperties: false, properties };
  const { summary, writes, shellOnly = false } = card;
  const prepare = checker(schema, dirname(path));
  const takes = withoutOurKeywords(schema, dirname(path));
  checkDefaults(takes);
  const settings = Object.keys(card.settings ?? {});
  const shellOnlyArguments = names.filter((word) => properties[word].shellOnly);
  const saysNo = card.saysNo ? plain.compile(card.saysNo) : () => false;
  return {
    name,
    summary,
    writes,
    takes,
    shellOnly,
    shellOnlyArguments,
    path,
    prepare,
    settings,
    saysNo,
  };
}

export function readProgram(path: string): Program | undefined {
  const card: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Object.hasOwn(card ?? {}, "start")) {
    return;
  }
  if (!checkProgram(card)) {
    return refuse(describeErrors(checkProgram.errors, ""));
  }
  const module = dirname(path);
  return {
    name: basename(module),
    summary: card.summary,
    start: card.start.map((word) =>
      /^(?:commands|node)\//.test(word) ? join(module, word) : word,
    ),
  };
}
