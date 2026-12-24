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
  /** Parts that the properties point at with $ref. */
  readonly $defs?: Schema;
}
export interface Tool {
  readonly name: string;
  readonly summary: string;
  readonly writes: string;
  /** Plain JSON Schema of every argument. Each door is made from this. */
  readonly takes: Takes;
  /** Arguments that run a command. A person at a shell could run it anyway, an agent over MCP could not. */
  readonly shellOnly: readonly string[];
}
interface FoundTool extends Tool {
  readonly path: string;
  /** Refuses wrong arguments, and turns the others into what run needs. */
  readonly prepare: (given: Given) => void;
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

/** Our four keywords in words that any JSON Schema reader understands. */
function withoutOurKeywords(schema: Schema, folder: string): Takes {
  return JSON.parse(JSON.stringify(schema), (_key, node) => {
    const { reads, adapters, path, shellOnly, ...rest } = node ?? {};
    if (typeof (path ?? shellOnly) === "boolean") {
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

type Replacement = (text: string) => unknown;

/**
 * Turns the schema of a tool into a check of its arguments, which also replaces paths by what the
 * files hold, and names by adapters. A mistake in the schema is refused before anybody uses the tool.
 */
function openChecker(formats: Formats) {
  const ajv = new Ajv2020({ strictTypes: false, useDefaults: true });
  /** Of the tool that is being read. Its adapters are found from here. */
  let folder = "";
  ajv.addKeyword({ keyword: "shellOnly", metaSchema: { const: true } });
  const replacing = (
    keyword: string,
    metaSchema: Schema,
    replacementFor: (word: string) => Replacement,
  ) =>
    ajv.addKeyword({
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
  replacing("reads", { type: "string" }, (format) => {
    formats.schemaOf(format);
    return (path) => formats.open(path, format);
  });
  replacing("path", { const: true }, () => formats.pathAt);
  replacing("adapters", { type: "string" }, (home) => {
    const place = join(folder, home);
    const names = adaptersIn(place);
    if (names.length === 0) {
      refuse(`There is no adapter in ${place}.`);
    }
    return (name) =>
      names.includes(name)
        ? require(join(place, `${name}.ts`))
        : refuse(`There is no "${name}" here. Choose from: ${names.join(", ")}.`);
  });
  return (schema: Schema, home: string): FoundTool["prepare"] => {
    folder = home;
    const isRight = ajv.compile(schema);
    return (given) => {
      if (!isRight(given)) {
        refuse(`Wrong arguments: ${ajv.errorsText(isRight.errors, { dataVar: "arguments" })}.`);
      }
    };
  };
}

function save(document: Document, file: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(document, null, 2)}\n`);
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

/** One for all, because making one takes longer than anything it does. */
const plain = new Ajv2020({ strictTypes: false });

const checkCard = plain.compile<ToolCard>(
  JSON.parse(readFileSync(join(import.meta.dirname, "../contract/tool.schema.json"), "utf8")),
);

/** Whoever uses the tool did not write its defaults, and could not mend them. */
function checkDefaults({ $defs = {}, properties }: Takes): void {
  const defaults = Object.fromEntries(
    Object.entries(properties)
      .filter(([, schema]) => schema.default !== undefined)
      .map(([name, schema]) => [name, schema.default]),
  );
  if (!plain.validate({ $defs, properties }, defaults)) {
    refuse(`Wrong default: ${plain.errorsText(plain.errors, { dataVar: "defaults" })}.`);
  }
}

function readTool(
  path: string,
  formats: Formats,
  checker: ReturnType<typeof openChecker>,
): FoundTool {
  const card: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!checkCard(card)) {
    return refuse(checkCard.errors?.map((e) => `${e.instancePath} ${e.message}`).join(", ") ?? "");
  }
  formats.schemaOf(card.writes);
  const name = basename(path, ".tool.json");
  if (name === "mcp") {
    refuse(`"mcp" is the word that starts the tools for an agent. Give the tool another name.`);
  }
  const parts = [card.input.properties, card.settings ?? {}, everyToolTakes];
  const names = parts.flatMap((part) => Object.keys(part));
  const twice = names.find((word, index) => names.indexOf(word) !== index);
  if (twice) {
    refuse(`"${twice}" is named twice, or is an argument that every tool has.`);
  }
  const unknown = card.input.required?.find((word) => !names.includes(word));
  if (unknown) {
    refuse(`"${unknown}" is required, but no argument has that name.`);
  }
  const properties = Object.assign({}, ...parts);
  const schema = { ...card.input, additionalProperties: false, properties };
  const { summary, writes } = card;
  const prepare = checker(schema, dirname(path));
  const takes = withoutOurKeywords(schema, dirname(path));
  checkDefaults(takes);
  const settings = Object.keys(card.settings ?? {});
  const shellOnly = names.filter((word) => properties[word].shellOnly);
  const saysNo = card.saysNo ? plain.compile(card.saysNo) : () => false;
  return { name, summary, writes, takes, shellOnly, path, prepare, settings, saysNo };
}

export async function openToolbox(folder: string) {
  const root = resolve(folder);
  const formats = await openFormats(root);
  const checker = openChecker(formats);
  const tools = new Map<string, FoundTool>();
  /** What had to be left out. One broken tool must not stop the others. */
  const problems = [...formats.problems];
  for (const path of findIn(root, "{capabilities/*/*,experiments/*}/*.tool.json")) {
    try {
      const tool = readTool(path, formats, checker);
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
    const { path, prepare, writes, saysNo } = find(name);
    const layers = layersFor(name, given["game"] as string | undefined);
    const all: Given = Object.assign({}, ...layers.map(({ settings }) => settings), given);
    prepare(all);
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
