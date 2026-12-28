import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { Ajv2020 } from "ajv/dist/2020.js";

import { adaptersAt } from "./adapters.ts";
import { refuse } from "./command-error.ts";
import { describeErrors } from "./describe-errors.ts";
import { withTodaysNames } from "./format-names.ts";
import type { ToolCard } from "./generated/tool.ts";
import type { ToolEvent } from "./generated/tool-event.ts";
import {
  type Document,
  type Formats,
  findIn,
  openFormats,
  replacing,
  type Schema,
} from "./schema-validation.ts";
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
  /** The whole tool is not offered over MCP. */
  readonly shellOnly: boolean;
  /** Arguments that run a command. A person at a shell could run it anyway, an agent over MCP could not. */
  readonly shellOnlyArguments: readonly string[];
}
/** What a capability starts itself, with a command line of its own. */
export interface Program {
  readonly name: string;
  readonly summary: string;
  readonly start: readonly string[];
}
interface FoundTool extends Tool {
  readonly path: string;
  /** Refuses wrong arguments, and turns the others into what run needs. */
  readonly prepare: (given: Given) => void;
  readonly settings: readonly string[];
  readonly saysNo: (answer: Document) => boolean;
}
/** What run gets beside its arguments, together with tell: any other tool, by name. */
export type Call = (name: string, given: Given) => Promise<Answer>;
export type Answer = Document | { readonly savedTo: string };
/** Tells what happened while a tool still works. A door that can show it at once does so. */
export type Tell = (event: ToolEvent) => void;
export type Toolbox = Awaited<ReturnType<typeof openToolbox>>;

const everyToolTakes = {
  game: { type: "string", description: "Folder of the game whose settings.json counts." },
  saveTo: { type: "string", description: "Save the answer here, and answer with the path only." },
};
/** Flags that a shell keeps for itself, so no tool may use them. */
export const doorOptions = { help: { type: "boolean" }, json: { type: "boolean" } } as const;

const formatNames = {
  type: ["string", "array"],
  items: { type: "string" },
  minItems: 1,
} as const;

/** Our four keywords in words that any JSON Schema reader understands. */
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

/**
 * Turns the schema of a tool into a check of its arguments, which also replaces paths by what the
 * files hold, and names by adapters. A mistake in the schema is refused before anybody uses the tool.
 */
function openChecker(formats: Formats) {
  const ajv = new Ajv2020({ strictTypes: false, useDefaults: true, verbose: true });
  /** Of the tool that is being read. Its adapters are found from here. */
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

function save(document: Document, file: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(document, null, 2)}\n`);
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

/** One for all, because making one takes longer than anything it does. */
const plain = new Ajv2020({ strictTypes: false, verbose: true });

const checkCard = plain.compile<ToolCard>(
  JSON.parse(readFileSync(join(import.meta.dirname, "../schemas/tool.schema.json"), "utf8")),
);

const { summary, start } = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../repository-checks/schemas/module.schema.json"),
    "utf8",
  ),
).properties;
const checkProgram = plain.compile<Omit<Program, "name">>({
  type: "object",
  required: ["summary", "start"],
  properties: { summary, start },
});

/** Whoever uses the tool did not write its defaults, and could not mend them. */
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

function readTool(
  path: string,
  formats: Formats,
  checker: ReturnType<typeof openChecker>,
): FoundTool {
  const card: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!checkCard(card)) {
    return refuse(describeErrors(checkCard.errors, ""));
  }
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

function readProgram(path: string): Program | undefined {
  const card: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Object.hasOwn(card ?? {}, "start")) {
    return;
  }
  if (!checkProgram(card)) {
    return refuse(describeErrors(checkProgram.errors, ""));
  }
  const home = dirname(path);
  return {
    name: basename(home),
    summary: card.summary,
    start: card.start.map((word) => (/^(?:commands|node)\//.test(word) ? join(home, word) : word)),
  };
}

/** With only, no more than the tool of that name is read, and others when it asks for them, so the start is faster. */
export async function openToolbox(
  folder: string,
  { only, beside }: { only?: string | undefined; beside?: string | undefined } = {},
) {
  const root = resolve(folder);
  const formats = await openFormats(root, { checksEach: only === undefined, beside });
  const checker = openChecker(formats);
  const tools = new Map<string, FoundTool>();
  const programs = new Map<string, Program>();
  /** What had to be left out. One broken tool must not stop the others. */
  const problems = [...formats.problems];

  function addEach<Found extends { readonly name: string }>(
    paths: string[],
    known: Map<string, Found>,
    read: (path: string) => Found | undefined,
  ): void {
    for (const path of paths) {
      try {
        const found = read(path);
        if (found) {
          refuseTakenName(found.name);
          known.set(found.name, found);
        }
      } catch (error) {
        problems.push(`Left out ${path}: ${(error as Error).message}`);
      }
    }
  }

  function refuseTakenName(name: string): void {
    if (name === "mcp") {
      refuse(`"mcp" is the word that starts the tools for an agent. Give the tool another name.`);
    }
    if (tools.has(name) || programs.has(name)) {
      refuse(`Another tool is already called ${name}.`);
    }
  }

  const inBoth = (pattern: string, nameOf: (path: string) => string): string[] => {
    const here = findIn(root, pattern);
    const names = new Set(here.map(nameOf));
    const there = beside ? findIn(resolve(beside), pattern) : [];
    return [...here, ...there.filter((path) => !names.has(nameOf(path)))];
  };
  const cards = inBoth(
    "{libraries/*/commands,libraries/*/commands/*,tools/*/commands,tools/*/commands/*,experiments/*}/*.tool.json",
    (path) => basename(path),
  );
  const read = (path: string): FoundTool => readTool(path, formats, checker);
  const toolsCalled = (name: string): string[] =>
    cards.filter((path) => basename(path) === `${name}.tool.json`);
  const capabilities = inBoth("{libraries,tools}/*/module.json", (path) => basename(dirname(path)));
  const isWanted = (path: string): boolean =>
    only === undefined || basename(dirname(path)) === only;

  addEach(only === undefined ? cards : toolsCalled(only), tools, read);
  addEach(capabilities.filter(isWanted), programs, readProgram);

  function find(name: string): FoundTool {
    const before = problems.length;
    if (only !== undefined && !tools.has(name)) {
      addEach(toolsCalled(name), tools, read);
    }
    const reasons = problems.slice(before);
    return tools.get(name) ?? refuse([`There is no tool called ${name}.`, ...reasons].join("\n"));
  }

  function layersFor(name: string, game?: string): Layer[] {
    const known = new Set(find(name).settings);
    return settingsLayers(formats, root, game).map(({ from, settings }) => ({
      from,
      settings: Object.fromEntries(Object.entries(settings).filter(([key]) => known.has(key))),
    }));
  }

  const call: Call = async (name, given) => (await carryOut(name, given)).answer;

  async function carryOut(
    name: string,
    given: Given,
    show: Tell = () => undefined,
  ): Promise<{ answer: Answer; isNo: boolean }> {
    const { path, prepare, writes, saysNo } = find(name);
    const { game } = given;
    const layers = layersFor(name, typeof game === "string" ? game : undefined);
    const settings = layers.map((layer) => layer.settings);
    const all: Given = structuredClone(Object.assign({}, ...settings, given));
    prepare(all);
    const { saveTo, ...rest } = all;
    const { run } = await import(pathToFileURL(path.replace(/\.tool\.json$/, ".ts")).href);
    const tell: Tell = (event) => {
      const current = withTodaysNames(event);
      formats.check(current, "tool-event/1", `The event of ${name}`);
      show(current);
    };
    const document: Document = withTodaysNames(await run(rest, { call, tell }));
    formats.check(document, writes, `The answer of ${name}`);
    const isNo = saysNo(document);
    if (!saveTo) {
      return { answer: document, isNo };
    }
    const file = resolve(String(saveTo));
    return { answer: { savedTo: save(formats.forFile(document, writes, file), file) }, isNo };
  }

  return { tools, programs, problems, schemaOf: formats.schemaOf, layersFor, call, carryOut };
}
