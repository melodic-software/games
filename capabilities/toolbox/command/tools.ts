import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";

import { Ajv2020 } from "ajv/dist/2020.js";
import type { DataValidationCxt } from "ajv/dist/types/index.js";

import { type Document, type Formats, findIn, openFormats, type Schema } from "./formats.ts";
import type { ToolCard } from "./generated/tool.ts";
import { refuse } from "./refuse.ts";
import { type Layer, settingsLayers } from "./settings.ts";

export type Given = Record<string, unknown>;
/** What a door needs to know about one argument. */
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
}
export interface Tool {
  readonly name: string;
  readonly summary: string;
  readonly writes: string;
  /** Plain JSON Schema of every argument. Each door is made from this. */
  readonly takes: Takes;
}
interface FoundTool extends Tool {
  readonly path: string;
  readonly schema: Schema;
  readonly settings: readonly string[];
  readonly saysNo: (answer: Document) => boolean;
}
/** What run gets beside its arguments: any other tool, by name. */
export type Call = (name: string, given: Given) => Promise<Answer>;
export type Answer = Document | { readonly savedTo: string };
export type Toolbox = Awaited<ReturnType<typeof openToolbox>>;

const require = createRequire(import.meta.url);
const everyToolTakes = {
  game: { type: "string", description: "Folder of the game whose settings.json counts." },
  saveTo: { type: "string", description: "Save the answer here, and answer with the path only." },
};

const adaptersIn = (folder: string): string[] =>
  findIn(folder, "*.ts")
    .filter((path) => !path.endsWith(".test.ts"))
    .map((path) => basename(path, ".ts"));

/** Our three keywords in words that any JSON Schema reader understands. */
function withoutOurKeywords(schema: Schema, folder: string): Takes {
  return JSON.parse(JSON.stringify(schema), (_key, node) => {
    const { reads, adapters, path, ...rest } = node ?? {};
    if (typeof path === "boolean") {
      return rest;
    }
    if (typeof reads === "string") {
      const description = [rest.description, `Path of a ${reads} file.`].filter(Boolean).join(" ");
      return { ...rest, type: "string", description };
    }
    if (typeof adapters === "string") {
      return { ...rest, type: "string", enum: adaptersIn(join(folder, adapters)) };
    }
    return node;
  });
}

/** Checks the arguments. Turns paths into what the files hold, and names into adapters. */
function checker(formats: Formats, schema: Schema, folder: string) {
  const ajv = new Ajv2020({ strictTypes: false, useDefaults: true });
  const replacing = (keyword: string, replacement: (word: string, text: string) => unknown) =>
    ajv.addKeyword({
      keyword,
      type: "string",
      modifying: true,
      validate: (word: string, text: string, _schema: unknown, at?: DataValidationCxt) => {
        if (at) {
          at.parentData[at.parentDataProperty] = replacement(word, text);
        }
        return true;
      },
    });
  replacing("reads", (format, path) => formats.open(path, format));
  replacing("path", (_isPath, text) => formats.pathAt(text));
  replacing("adapters", (home, name) => {
    const names = adaptersIn(join(folder, home));
    return names.includes(name)
      ? require(join(folder, home, `${name}.ts`))
      : refuse(`There is no "${name}" here. Choose from: ${names.join(", ")}.`);
  });
  return (given: Given): void => {
    if (!ajv.validate(schema, given)) {
      refuse(`Wrong arguments: ${ajv.errorsText(ajv.errors, { dataVar: "arguments" })}.`);
    }
  };
}

function save(document: Document, file: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(document, null, 2)}\n`);
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

const checkCard = new Ajv2020().compile<ToolCard>(
  JSON.parse(readFileSync(join(import.meta.dirname, "../contract/tool.schema.json"), "utf8")),
);

function readTool(path: string, formats: Formats): FoundTool {
  const card: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!checkCard(card)) {
    return refuse(checkCard.errors?.map((e) => `${e.instancePath} ${e.message}`).join(", ") ?? "");
  }
  formats.schemaOf(card.writes);
  const parts = [card.input.properties, card.settings ?? {}, everyToolTakes];
  const names = parts.flatMap((part) => Object.keys(part));
  const twice = names.find((word, index) => names.indexOf(word) !== index);
  if (twice) {
    refuse(`"${twice}" is named twice, or is an argument that every tool has.`);
  }
  const properties = Object.assign({}, ...parts);
  const schema = { ...card.input, additionalProperties: false, properties };
  const { summary, writes } = card;
  const takes = withoutOurKeywords(schema, dirname(path));
  const settings = Object.keys(card.settings ?? {});
  const saysNo = card.saysNo ? new Ajv2020({ strict: false }).compile(card.saysNo) : () => false;
  const name = basename(path, ".tool.json");
  return { name, summary, writes, takes, path, schema, settings, saysNo };
}

export async function openToolbox(folder: string) {
  const root = resolve(folder);
  const formats = await openFormats(root);
  const tools = new Map<string, FoundTool>();
  /** What had to be left out. One broken tool must not stop the others. */
  const problems = [...formats.problems];
  for (const path of findIn(root, "{capabilities/*/*,experiments/*}/*.tool.json")) {
    try {
      const tool = readTool(path, formats);
      if (tools.has(tool.name)) {
        refuse(`Another tool is already called ${tool.name}.`);
      }
      tools.set(tool.name, tool);
    } catch (error) {
      problems.push(`Left out ${path}: ${(error as Error).message}`);
    }
  }

  const find = (name: string) => tools.get(name) ?? refuse(`There is no tool called ${name}.`);

  function layersFor(name: string, game?: string): Layer[] {
    const known = new Set(find(name).settings);
    return settingsLayers(formats, root, game).map(({ from, settings }) => ({
      from,
      settings: Object.fromEntries(Object.entries(settings).filter(([key]) => known.has(key))),
    }));
  }

  const call: Call = async (name, given) => (await carryOut(name, given)).answer;

  async function carryOut(name: string, given: Given): Promise<{ answer: Answer; isNo: boolean }> {
    const { path, schema, writes, saysNo } = find(name);
    const layers = layersFor(name, given["game"] as string | undefined);
    const all: Given = Object.assign({}, ...layers.map(({ settings }) => settings), given);
    checker(formats, schema, dirname(path))(all);
    const { saveTo, ...rest } = all;
    const { run } = await import(path.replace(/\.tool\.json$/, ".ts"));
    const document: Document = await run(rest, { call });
    formats.check(document, writes, `The answer of ${name}`);
    const isNo = saysNo(document);
    if (!saveTo) {
      return { answer: document, isNo };
    }
    const file = resolve(String(saveTo));
    return { answer: { savedTo: save(formats.forFile(document, writes, file), file) }, isNo };
  }

  return { tools, problems, schemaOf: formats.schemaOf, layersFor, call, carryOut };
}
