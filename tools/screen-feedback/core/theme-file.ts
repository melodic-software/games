import schema from "../schemas/feedback-theme.schema.json" with { type: "json" };
import type { Theme } from "./ready-made.ts";
import { isRecord, mistakeInLook } from "./settings.ts";

const { minLength, maxLength, pattern } = schema.$defs.name;
const head = { format: schema.properties.format.const, version: schema.properties.version.const };
const formOfName = new RegExp(pattern, "u");
const partsOfFile = Object.keys(schema.properties);
const lettersOf = (name: string): string[] => [...name];

export function mistakeInName(name: unknown): string | undefined {
  const isName =
    typeof name === "string" &&
    lettersOf(name).length >= minLength &&
    lettersOf(name).length <= maxLength &&
    formOfName.test(name);
  return isName
    ? undefined
    : `"name" cannot be ${JSON.stringify(name)}. It can be: ${minLength} to ${maxLength} characters, no space at either end, no control character.`;
}

function mistakesInValues(values: unknown): string[] {
  if (values === undefined) {
    return ['"values" is missing.'];
  }
  return isRecord(values)
    ? Object.entries(values).flatMap(([name, value]) => mistakeInLook(name, value) ?? [])
    : [`"values" cannot be ${JSON.stringify(values)}. It can be: an object in JSON.`];
}
function mistakesInParts(found: Readonly<Record<string, unknown>>): string[] {
  const { name, values } = found;
  const inName = name === undefined ? '"name" is missing.' : mistakeInName(name);
  return [
    ...Object.keys(found)
      .filter((part) => !partsOfFile.includes(part))
      .map((part) => `There is no "${part}" in a theme. There are: ${partsOfFile.join(", ")}.`),
    ...(inName ? [inName] : []),
    ...mistakesInValues(values),
  ];
}
export const mistakesInTheme = (found: unknown): string[] =>
  isRecord(found) ? mistakesInParts(found) : ["A theme is an object in JSON."];

function mistakesInFile(found: unknown): readonly string[] {
  if (!isRecord(found)) {
    return mistakesInTheme(found);
  }
  const { format, version, ...theme } = found;
  for (const [part, given, wanted] of [
    ["format", format, head.format],
    ["version", version, head.version],
  ] as const) {
    if (given === undefined) {
      return [`"${part}" is missing. This tool reads ${JSON.stringify(wanted)}.`];
    }
    if (given !== wanted) {
      return [
        `"${part}" cannot be ${JSON.stringify(given)}. This tool reads ${JSON.stringify(wanted)}.`,
      ];
    }
  }
  return mistakesInTheme(theme);
}

export type ReadTheme =
  | { readonly theme: Theme; readonly mistakes?: never }
  | { readonly theme?: never; readonly mistakes: readonly string[] };

export function readTheme(text: string, place: string): ReadTheme {
  let found: unknown;
  try {
    found = JSON.parse(text);
  } catch (error) {
    return { mistakes: [`${place}: ${(error as Error).message}`] };
  }
  const mistakes = mistakesInFile(found);
  if (mistakes.length > 0) {
    return { mistakes: mistakes.map((mistake) => `${place}: ${mistake}`) };
  }
  const { name, values } = found as Theme;
  return { theme: { name, values } };
}

export const textOfTheme = ({ name, values }: Theme): string =>
  `${JSON.stringify({ ...head, name, values }, undefined, 2)}\n`;

export const fileNameOf = (name: string): string =>
  name
    .toLowerCase()
    .replaceAll(/[^\p{Letter}\p{Mark}\p{Number}]+/gu, "-")
    .replaceAll(/^-|-$/g, "") || "theme";

export function freeName(wished: string, shelf: readonly Pick<Theme, "name">[]): string {
  const taken = new Set(shelf.map(({ name }) => name.toLowerCase()));
  for (let count = 1; ; count += 1) {
    const end = count === 1 ? "" : ` ${count}`;
    const begin = lettersOf(wished).slice(0, maxLength - end.length);
    const name = `${begin.join("").trimEnd()}${end}`;
    if (!taken.has(name.toLowerCase())) {
      return name;
    }
  }
}
