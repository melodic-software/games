import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { refuse } from "./command-error.ts";
import { withTodaysNames } from "./format-names.ts";
import type { ToolEvent } from "./generated/tool-event.ts";
import { moduleFolders } from "./module-folders.ts";
import { type Document, findIn, openFormats } from "./schema-validation.ts";
import { type Layer, settingsLayers } from "./settings.ts";
import {
  type Argument,
  doorOptions,
  type FoundTool,
  type Given,
  openChecker,
  type Program,
  readProgram,
  readTool,
  type Takes,
  type Tool,
} from "./tool-loading.ts";

export { type Argument, doorOptions, type Given, type Program, type Takes, type Tool };

export type Call = (name: string, given: Given) => Promise<Answer>;
export type Answer = Document | { readonly savedTo: string };
export type Tell = (event: ToolEvent) => void;
export type Toolbox = Awaited<ReturnType<typeof openToolbox>>;

function save(document: Document, file: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.${process.pid}`, `${JSON.stringify(document, null, 2)}\n`);
  renameSync(`${file}.${process.pid}`, file);
  return file;
}

export async function openToolbox(
  folder: string,
  { only, beside }: { only?: string | undefined; beside?: string | undefined } = {},
) {
  const root = resolve(folder);
  const formats = await openFormats(root, { checksEach: only === undefined, beside });
  const checker = openChecker(formats);
  const tools = new Map<string, FoundTool>();
  const programs = new Map<string, Program>();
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

  const inBoth = (
    patternFor: (modules: string) => string,
    nameOf: (path: string) => string,
  ): string[] => {
    const findAt = (place: string): string[] => findIn(place, patternFor(moduleFolders(place)));
    const here = findAt(root);
    const names = new Set(here.map(nameOf));
    const there = beside ? findAt(resolve(beside)) : [];
    return [...here, ...there.filter((path) => !names.has(nameOf(path)))];
  };
  const cards = inBoth(
    (modules) => `{${modules}/commands,${modules}/commands/*,experiments/*}/*.tool.json`,
    (path) => basename(path),
  );
  const read = (path: string): FoundTool => readTool(path, formats, checker);
  const toolsCalled = (name: string): string[] =>
    cards.filter((path) => basename(path) === `${name}.tool.json`);
  const capabilities = inBoth(
    (modules) => `${modules}/module.json`,
    (path) => basename(dirname(path)),
  );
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
