import layout from "../layout.json" with { type: "json" };
import { lineOf } from "../repository.ts";
import { isNode, type Node, nameOf, type Place, textOf } from "../syntax-tree.ts";
import { mayNamePorts, portsInFile, portsNamedBy } from "./ports.ts";
import { isBareFileName, isConstantText, saysWhatItIs, unwrapped } from "./texts.ts";

export type Kind =
  "address or key" | "constant" | "file name" | "list" | "number" | "pattern" | "port";
export interface Fact {
  readonly line: number;
  readonly name: string;
  readonly kind: Kind;
  readonly isConstant: boolean;
}
type Named = Pick<Fact, "kind" | "name" | "isConstant">;

const { shortestPattern, shortestList, shortestNumber } = layout.namedValues;
const saysNothing: readonly unknown[] = [0, 1, -1, ""];
const isSettings = (path: string): boolean => /(^|[/-])settings\.json$/.test(path);

export const hasFacts = (path: string): boolean => isSettings(path) || mayNamePorts(path);

const fact = (kind: Kind, what: string, isConstant = false): Named => ({
  kind,
  name: `${kind} ${what}`,
  isConstant,
});

function patternIn({ regex }: Node): Named[] {
  if (!regex) {
    return [];
  }
  const { pattern, flags } = regex as { pattern: string; flags: string };
  return pattern.length < shortestPattern
    ? []
    : [fact("pattern", `/${pattern}/${flags.replace("g", "")}`)];
}

const digitsOf = (value: number): number =>
  String(value)
    .replace(/e.*/, "")
    .replace(".", "")
    .replaceAll(/^0+|0+$/g, "").length;
const isBitMask = (value: number): boolean =>
  [value, value + 1].some((one) => Number.isInteger(Math.log2(one)));
function numberIn({ type, value }: Node): Named[] {
  const isLong =
    type === "Literal" && typeof value === "number" && digitsOf(value) >= shortestNumber;
  return isLong && !isBitMask(value) ? [fact("number", String(value))] : [];
}

function textIn(node: Node, parents: readonly Node[]): Named[] {
  const text = textOf(node);
  const isOfAnother = /^(Import|Export|TSLiteral)/.test(parents.at(-1)?.type ?? "");
  if (text === undefined || isOfAnother || !saysWhatItIs(text)) {
    return [];
  }
  const kind = isBareFileName(text) ? "file name" : "address or key";
  return [fact(kind, JSON.stringify(text), isConstantText(node, parents))];
}

const calculate: Readonly<Record<string, (one: number, other: number) => number>> = {
  "+": (one, other) => one + other,
  "-": (one, other) => one - other,
  "*": (one, other) => one * other,
  "/": (one, other) => one / other,
  "**": (one, other) => one ** other,
};
function valueIn(given: unknown): number | string | undefined {
  const node = unwrapped(given);
  if (node?.type === "UnaryExpression" && node.operator === "-") {
    const value = valueIn(node.argument);
    return typeof value === "number" ? -value : undefined;
  }
  if (node?.type === "BinaryExpression") {
    const [one, other] = [valueIn(node.left), valueIn(node.right)];
    const areNumbers = typeof one === "number" && typeof other === "number";
    return areNumbers ? calculate[String(node.operator)]?.(one, other) : undefined;
  }
  return node?.type === "Literal" && typeof node.value === "number"
    ? node.value
    : node && textOf(node);
}
const constantCalled = (name: string, value: unknown): Named[] =>
  (typeof value !== "number" && typeof value !== "string") || saysNothing.includes(value)
    ? []
    : [
        fact(
          "constant",
          `${name.replaceAll("_", "").toLowerCase()} = ${JSON.stringify(value)}`,
          true,
        ),
      ];
const constantIn = ({ type, id, init }: Node, parents: readonly Node[]): Named[] =>
  type === "VariableDeclarator" &&
  parents.at(-1)?.kind === "const" &&
  isNode(id) &&
  id.type === "Identifier"
    ? constantCalled(nameOf(id), valueIn(init))
    : [];

function listIn({ type, elements }: Node, parents: readonly Node[]): Named[] {
  if (type !== "ArrayExpression") {
    return [];
  }
  const texts = (elements as (Node | null)[]).flatMap((one) => (one && textOf(one)) ?? []);
  const isList = texts.length >= shortestList && texts.length === (elements as unknown[]).length;
  const isTyped = parents.some(
    ({ type, id }) =>
      type === "TSSatisfiesExpression" ||
      (type === "VariableDeclarator" && isNode(id) && isNode(id.typeAnnotation)),
  );
  return isList && !isTyped
    ? [fact("list", texts.toSorted((a, b) => a.localeCompare(b)).join(" "))]
    : [];
}

const portIn = (node: Node): Named[] =>
  portsNamedBy(node).map((port) => fact("port", String(port), true));

const kinds = [patternIn, numberIn, textIn, constantIn, listIn, portIn];

function settingsIn(value: unknown, name = ""): { readonly name: string; readonly all: Named[] }[] {
  if (typeof value !== "object" || value === null) {
    return [{ name, all: constantCalled(name, value) }];
  }
  return Array.isArray(value)
    ? []
    : Object.entries(value).flatMap(([key, below]) => settingsIn(below, key));
}
export function factsInJson(path: string, source: string): Fact[] {
  const ports = mayNamePorts(path) ? portsInFile(path, source) : [];
  const settings = isSettings(path) ? settingsIn(JSON.parse(source)) : [];
  const lineContaining = (text: string): number => lineOf(source, source.indexOf(text));
  return [
    ...ports.map(({ port }) => ({
      ...fact("port", String(port), true),
      line: lineContaining(String(port)),
    })),
    ...settings.flatMap(({ name, all }) =>
      all.map((one) => ({ ...one, line: lineContaining(JSON.stringify(name)) })),
    ),
  ];
}

export const factsAt = ({ node, parents }: Place): Named[] =>
  kinds.flatMap((find) => find(node, parents));
