import { inspect, parseArgs } from "node:util";

import { refuse } from "./refuse.ts";
import type { Argument, Given, Tool, Toolbox } from "./tools.ts";

const flagOf = (name: string): string =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function help(toolbox: Toolbox, tool: Tool, game?: string): string {
  const layers = toolbox.layersFor(tool.name, game);
  const rows = Object.entries(tool.takes.properties).flatMap(([name, schema]) => {
    const layer = layers.findLast(({ settings }) => name in settings);
    const now = layer?.settings[name] ?? schema.default;
    const needed = tool.takes.required?.includes(name) ? "  needed" : "";
    return [
      `  --${flagOf(name)} <${schema.enum?.join("|") ?? schema.type}>${needed}`,
      ...(schema.description ? [`      ${schema.description}`] : []),
      ...(now === undefined
        ? []
        : [`      Now ${JSON.stringify(now)}, from ${layer?.from ?? "the tool"}.`]),
    ];
  });
  return [
    `${tool.name}: ${tool.summary}`,
    "",
    ...rows,
    "  --json",
    "      Answer with JSON.",
    "",
    `Answers with ${tool.writes}.`,
  ].join("\n");
}

function fromText(
  text: string | boolean,
  { type = "value" }: Partial<Argument>,
  flag: string,
): unknown {
  if (typeof text === "boolean" || type === "string") {
    return text;
  }
  try {
    return JSON.parse(text);
  } catch {
    return refuse(`--${flag} needs a ${type}, not "${text}".`);
  }
}

type Flags = Record<string, string | boolean | (string | boolean)[] | undefined>;

function readFlags(tool: Tool, args: string[]): Flags {
  const options = Object.entries(tool.takes.properties).map(
    ([name, { type }]) =>
      [
        flagOf(name),
        { type: type === "boolean" ? "boolean" : "string", multiple: type === "array" },
      ] as const,
  );
  const doorOptions = { help: { type: "boolean" }, json: { type: "boolean" } } as const;
  try {
    return parseArgs({
      args,
      allowNegative: true,
      options: { ...Object.fromEntries(options), ...doorOptions },
    }).values;
  } catch (error) {
    return refuse(`${(error as Error).message}\nSee ${tool.name} --help.`);
  }
}

/** Node cuts long lists and texts short, and an answer must never lose a part in silence. */
const everything = { depth: null, maxArrayLength: null, maxStringLength: null };

interface Printed {
  readonly text: string;
  readonly isNo: boolean;
}

export async function commandLine(toolbox: Toolbox, tool: Tool, args: string[]): Promise<Printed> {
  const flags = readFlags(tool, args);
  const { help: wantsHelp, json: wantsJson, game } = flags;
  if (wantsHelp) {
    return { text: help(toolbox, tool, game as string | undefined), isNo: false };
  }
  const given: Given = {};
  for (const [name, schema] of Object.entries(tool.takes.properties)) {
    const flag = flagOf(name);
    const value = flags[flag];
    if (Array.isArray(value)) {
      given[name] = value.map((item) => fromText(item, schema.items ?? {}, flag));
    } else if (value !== undefined) {
      given[name] = fromText(value, schema, flag);
    }
  }
  const { answer, isNo } = await toolbox.carryOut(tool.name, given);
  const text = wantsJson ? JSON.stringify(answer, null, 2) : inspect(answer, everything);
  return { text, isNo };
}
